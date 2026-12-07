"""Step ④: free text -> a loose `InterpretedMessage` (LLM call #2 of 3).

One sentence can say several things ("비가 오고, 예약이 1시간 당겨졌고, 점심은 대기 40분"), so the
LLM lists every event it hears, plus the traveller's wishes ("실내에 있고 싶어요"). It only fills
in what the user literally said: no clock arithmetic, no activity ids. A rule-based step
(services/event_builder.py) turns each item into a `DisruptionEvent` afterwards, filling the
usual gaps by rule ("no time said" -> now) or asking (invariant 4). The result is shown as
chips the user can fix or remove before the engine runs.
"""

from typing import Literal

from pydantic import BaseModel, Field

from app.llm.provider import LLMProvider

SYSTEM_PROMPT = """\
You read one short message from a traveler whose day plan broke, and fill in a form.
List EVERY separate thing that happened, in the order said, one item each:
- DELAY: the traveler is running late or cannot move for a while (oversleeping, a late train).
  A clock time said instead of a length goes in new_time: "2시에나 출발할 수 있어" -> new_time
  "14:00"; "점심을 1시 반에 먹게 될 것 같아" -> new_time "13:30", activity_hint "점심".
- WEATHER: rain or bad weather (now, from some time, or all day). Rain said to start after a
  piece of the plan ("점심 이후로 비", "점심 먹고 나서부터 비") -> activity_hint "점심", time_from null.
- CLOSURE: a place in the plan is closed or unavailable, including a booking that was
  CANCELLED ("시부야 스카이 예약이 취소됐대" = CLOSURE, activity_hint "시부야 스카이"; never
  RESERVATION_CHANGE, which is only a booking moved to another time).
- FATIGUE: the traveler or a companion is tired, sick or in pain ("피곤해", "다리 아파", "감기
  기운"). A hectic morning, a delay or a long queue is not FATIGUE unless tiredness is said.
- EXTEND: the traveler wants MORE TIME at one place of the plan ("여기 20분만 더 있을래",
  "하라주쿠 30분 더", "쇼핑 더 하고 싶어"). Staying longer is EXTEND, never the rest wish.
  Allowing a place to be shorter or skipped ("파르코는 짧게 봐도 돼", "오모테산도는 안 가도 돼")
  is the opposite: not EXTEND, not any event here; it goes in `holds` as may_cut.
- WAIT: a queue or waiting time at one place of the plan ("대기 40분", "줄이 길어서 30분").
- RESERVATION_CHANGE: a reservation moved ("스카이 예약이 1시간 앞당겨졌어" -> activity_hint
  "스카이", shift_minutes -60, new_time null; "이자카야 예약을 20시로 바꿨어" -> new_time "20:00").
- SKIP: the traveler wants to leave out a place of the plan ("다케시타도리는 건너뛸래",
  "오모테산도 빼 주세요", "카페는 안 갈래") -> activity_hint. Not because it is closed (CLOSURE).
- MUST_VISIT: the traveler wants to add or must visit a place that is not in the plan
  ("도쿄타워 꼭 가고 싶어", "OO도 넣고 싶어").
- UNKNOWN: something happened but none of the above fits.
Rain said only as a condition ("비 오면 안 가도 돼", "비 올 때는") is not a WEATHER event.
A cause said in passing is still its own event: "비가 와서 실내에 있고 싶어" = WEATHER plus the
indoor wish; "피곤하고 비도 와서 쉬고 싶어" = FATIGUE and WEATHER plus the rest wish;
"비 와서 덜 걷고 싶어" = WEATHER (it is raining now) plus the less_walking wish. Rain is never only
a wish: whenever the sentence says it rains or will rain, list a WEATHER event.
Also list wishes about the rest of the day, if said:
- indoor: wants to stay inside ("실내에서", "비 안 맞는 곳").
- less_walking: wants to walk less.
- rest: wants a break or a slower day ("좀 쉬고 싶어"). Not more time at one place (that is EXTEND).
A wish alone is fine: then events may be empty.
Also list `holds`, what the traveler says about one place of the plan for this change:
- keep_place: do not swap it for another place ("다른 데로 바꾸긴 싫어", "라멘집은 그대로 갈래").
- may_cut: it may be shorter or left out if needed ("파르코는 짧게 봐도 돼", "오모테산도는 안 가도
  돼", "비 오면 굳이 안 가도 될 것 같아"). A wish to leave it out for sure is SKIP, not this.
Each hold has activity_hint (the place, as said) and evidence (the traveler's words, copied).
For each wish, `evidence` is the traveler's own words that say that wish, copied exactly from the
message ("쉬고 싶어", "실내에서", "덜 걷고"). No such words in the message = no wish: never add a
wish the traveler did not say. A place being closed is not the rest wish ("거기 오늘 쉰대",
"휴무래" = CLOSURE); wanting more time somewhere is not the rest wish ("쇼핑 더 하고 싶어" = EXTEND);
wanting to add a place is not a wish ("도쿄타워 꼭 가고 싶어" = MUST_VISIT, no wishes).

Rules:
- Copy only what the message says. If a field is not stated, use null. Never guess a number.
- Never compute clock times. "1시간 앞당겨졌어" -> shift_minutes -60, new_time null.
  "30분 늦춰졌어" -> shift_minutes 30. Only an explicit clock time goes in new_time.
- Convert spoken durations to minutes ("2시간" -> 120, "반나절" is not a number -> null).
- Times are 24-hour "HH:MM" strings exactly as stated ("12시부터" -> "12:00").
- whole_day is true only when the message says all day ("하루종일", "종일", "오늘 내내").
- activity_hint is the words the traveler used for a place in the plan ("점심 식당",
  "런던 아이"). Do not translate it and do not turn it into an id.
"""

EventKind = Literal[
    "DELAY",
    "WEATHER",
    "CLOSURE",
    "FATIGUE",
    "EXTEND",
    "WAIT",
    "RESERVATION_CHANGE",
    "MUST_VISIT",
    "SKIP",
    "UNKNOWN",
]
HoldKind = Literal["keep_place", "may_cut"]
WishKind = Literal["indoor", "less_walking", "rest"]


class InterpretedDisruption(BaseModel):
    """One event as heard. OpenAI structured output needs every field present, so optional ones
    are `| None` with no default; the model must write null explicitly."""

    type: EventKind
    delay_minutes: int | None = Field(description="DELAY: how long from now, in minutes")
    time_from: str | None = Field(description="WEATHER: start time, HH:MM, only if stated")
    time_to: str | None = Field(description="WEATHER: end time, HH:MM, only if stated")
    whole_day: bool | None = Field(description="WEATHER: true only if said to last all day")
    activity_hint: str | None = Field(
        description="CLOSURE/SKIP/EXTEND/WAIT/RESERVATION_CHANGE/MUST_VISIT/DELAY/WEATHER: the place"
    )
    extra_minutes: int | None = Field(description="EXTEND: extra minutes at the place")
    wait_minutes: int | None = Field(description="WAIT: minutes of queue or waiting")
    new_time: str | None = Field(description="RESERVATION_CHANGE: new clock time, HH:MM")
    shift_minutes: int | None = Field(
        description="RESERVATION_CHANGE: minutes moved, negative = earlier, positive = later"
    )


class HeardWish(BaseModel):
    wish: WishKind
    evidence: str = Field(description="the traveler's words that say this wish, copied exactly")


class HeardHold(BaseModel):
    kind: HoldKind
    activity_hint: str = Field(description="the place of the plan, as said")
    evidence: str = Field(description="the traveler's words that say this, copied exactly")


class InterpretedMessage(BaseModel):
    events: list[InterpretedDisruption]
    wishes: list[HeardWish]
    # Default for readings recorded before holds existed (fixtures); the model always writes it.
    holds: list[HeardHold] = Field(default_factory=list)


def _squeeze(s: str) -> str:
    return "".join(ch for ch in s if ch.isalnum()).casefold()


def said(evidence: str, text: str) -> bool:
    """The wish's evidence is really in the message (spaces, punctuation and case aside): a wish
    the model made up has no words of the traveler's to point to (live test 2026-11-27,
    "도쿄타워 꼭 가고 싶어" came back with indoor + less_walking + rest)."""
    words = _squeeze(evidence)
    return bool(words) and words in _squeeze(text)


def interpret(provider: LLMProvider, text: str) -> InterpretedMessage:
    """Raises `LLMOutputError` when the provider fails twice; the caller then asks the user."""
    return provider.complete_json(
        system=SYSTEM_PROMPT, user=text.strip(), schema=InterpretedMessage
    )
