"""Step ④–⑤: text -> (LLM) events + wishes as heard -> (rules) engine events, chips, questions.

I/O (the LLM call) happens here, never in the engine (invariant 1). Nothing on the way fails the
whole answer: what was understood comes back as chips, and only what is missing is asked
(decision 2026-11-26). Editing a chip or answering a question runs the rules again on the
edited drafts (`build_disruption`), without the LLM.
"""

import re
from collections.abc import Sequence

from app.llm.disruption_interpreter import InterpretedMessage, interpret, said
from app.llm.provider import LLMOutputError, LLMProvider
from app.schemas.disruption import (
    MAX_ITEMS,
    BuildRequest,
    EventDraft,
    HoldChip,
    InterpretItem,
    InterpretProblem,
    InterpretRequest,
    InterpretResponse,
    Question,
    WishChip,
)
from app.schemas.enums import Wish
from app.schemas.events import DelayEvent
from app.schemas.models import Activity
from app.services.event_builder import build_item, built_events, match_activities
from app.services.josa import with_josa

WISH_CHIPS: dict[Wish, str] = {
    Wish.INDOOR: "실내 위주로 · 야외 조각은 실내 장소를 먼저 찾아요",
    Wish.REST: "여유 있게 · 조각 사이를 넉넉히 비워요",
}
# Wishes that are a FATIGUE event for the engine (less walking): added once, as a draft, so the
# user sees it as a chip and can remove it like any other.
_FATIGUE_WISHES = (Wish.LESS_WALKING, Wish.REST)

_PROBLEM_CODE = {
    "type": "UNKNOWN_TYPE",
    "activity_id": "NO_MATCH",
}


_ALL_DAY_WORDS = ("하루종일", "종일", "내내", "하루내", "allday", "all day")
# Rain said as a condition, not as weather ("비 오면 굳이 안 가도 돼", live eval 2026-12-07).
_RAIN_IF = re.compile(r"비\s*가?\s*(오면|올\s*때|올\s*경우)")
_RAIN_IS = re.compile(
    r"(비|소나기|rain)\s*(가|도|는)?\s*(와|온|오고|오기|오는|내리|내려|쏟|왔|올\s*거|예보|그치)"
)


def _rain_only_if(text: str) -> bool:
    return bool(_RAIN_IF.search(text)) and not _RAIN_IS.search(text)


def _rain_said_when(e) -> bool:
    return bool(e.time_from or e.time_to or e.whole_day or e.activity_hint)


# The words a wish or tiredness needs in the traveler's own message (QA 2026-12-07: "라멘 1시간
# 기다릴래요. 파르코는 짧게 봐도 돼요" came back with rest + less walking, one run in two). The
# model's `evidence` must be real words (said) AND say that kind of thing (these lists).
_WISH_WORDS: dict[Wish, tuple[str, ...]] = {
    Wish.INDOOR: ("실내", "안에", "건물", "비안맞", "비피할", "indoor", "inside"),
    Wish.LESS_WALKING: ("걷", "걸어", "걸을", "도보", "다리", "발이", "walk"),
    Wish.REST: (
        "쉬",
        "쉼",
        "휴식",
        "여유",
        "천천히",
        "느긋",
        "늦게일어",
        "rest",
        "relax",
        "slow",
        "break",
    ),
}
_TIRED_WORDS = (
    "피곤",
    "지쳐",
    "지친",
    "힘들",
    "힘드",
    "아파",
    "아프",
    "아픈",
    "감기",
    "몸살",
    "컨디션",
    "체력",
    "졸려",
    "졸리",
    "녹초",
    "tired",
    "exhausted",
    "sick",
    "hurt",
)
_CANCEL_WORDS = ("취소", "캔슬", "cancel", "없어졌", "못하게됐", "안된대")
# "파르코는 짧게 봐도 돼요" came back as EXTEND with no minutes (live test 2026-12-07, both runs):
# a stay with no length said, in a message that only allows less, is dropped, not asked.
_LESS_WORDS = ("짧게", "줄여도", "빼도", "안가도", "생략", "건너뛰", "건너뛸")


# What a hold's evidence has to say (as for wishes: real words, and of that kind).
_HOLD_WORDS = {
    "keep_place": ("바꾸", "바뀌", "다른데", "다른곳", "대체", "그대로", "꼭거기", "거기로"),
    "may_cut": _LESS_WORDS + ("안가도", "굳이", "빼도", "줄여"),
}
# Stems as typed: "건너뛰고" and "건너뛸래요" share only "건너" (뛰 / 뛸 are different syllables), so
# both spellings are listed (live UI test 2026-12-07: "건너뛸래요" was silently dropped).
_SKIP_WORDS = (
    "건너뛰",
    "건너뛸",
    "건너뜀",
    "건너띄",
    "빼",
    "뺄",
    "안갈",
    "안가",
    "안들",
    "생략",
    "제외",
    "패스",
    "스킵",
    "skip",
)


def holds_from(
    message: InterpretedMessage, text: str, activities: Sequence[Activity]
) -> tuple[HoldChip, ...]:
    """The holds the traveler really said, each on exactly one piece (decision 2026-12-07)."""
    out: dict[tuple[str, str], HoldChip] = {}
    for h in message.holds:
        if not (said(h.evidence, text) and _has(_HOLD_WORDS[h.kind], h.evidence)):
            continue
        found = match_activities(h.activity_hint, activities)
        if len(found) != 1:
            continue
        a = found[0]
        words = (
            f"{with_josa(a.title, '은/는')} 다른 곳으로 바꾸지 않아요"
            if h.kind == "keep_place"
            else f"{with_josa(a.title, '은/는')} 줄이거나 빼도 돼요"
        )
        out[(h.kind, a.id)] = HoldChip(kind=h.kind, activity_id=a.id, text=words)
    return tuple(out.values())


def _allowance(e, text: str) -> bool:
    return e.type == "EXTEND" and not e.extra_minutes and _has(_LESS_WORDS, text)


def _has(words: tuple[str, ...], text: str) -> bool:
    flat = "".join(text.split()).casefold()
    return any(w in flat for w in words)


def _cancelled(e, text: str) -> bool:
    """A booking heard as "moved" with no new time, in a message that says cancelled: a closure
    (QA 2026-12-07: "예약이 취소됐대요" asked "몇 시로 바뀌었나요?" and blocked the rest)."""
    return (
        e.type == "RESERVATION_CHANGE"
        and not e.new_time
        and not e.shift_minutes
        and _has(_CANCEL_WORDS, text)
    )


def drafts_from(
    message: InterpretedMessage, text: str
) -> tuple[tuple[EventDraft, ...], tuple[Wish, ...]]:
    """The LLM's reading as editable drafts. A wish counts only when its evidence is in `text`
    (the traveler said it). The same event heard twice is one ("비 와서" -> WEATHER twice, live
    test 2026-11-27). UNKNOWN items are kept only when nothing else was understood (then the user
    is asked what happened); a less-walking or rest wish adds one FATIGUE draft when the message
    had none."""
    wishes = tuple(
        dict.fromkeys(
            Wish(w.wish)
            for w in message.wishes
            if said(w.evidence, text) and _has(_WISH_WORDS[Wish(w.wish)], w.evidence)
        )
    )
    all_day = _has(_ALL_DAY_WORDS, text)
    events = [
        # "하루 종일" only when said (live eval 2026-12-07: "비가 많이 오고 있어" came back all day).
        e.model_copy(update={"whole_day": None}) if e.whole_day and not all_day else e
        for e in message.events
        if not (e.type == "WEATHER" and _rain_only_if(text))
    ]
    events = [
        e.model_copy(update={"type": "CLOSURE"}) if _cancelled(e, text) else e
        for e in events
        # Tiredness only when said (or a rest / less-walking wish said it, below).
        if not (e.type == "FATIGUE" and not _has(_TIRED_WORDS, text)) and not _allowance(e, text)
        # Leaving a piece out only when the message says so.
        and not (e.type == "SKIP" and not _has(_SKIP_WORDS, text))
    ]
    unique = list({e.model_dump_json(): e for e in events}.values())
    # "15시까지 비" also heard as a bare "비": the bare one says nothing more (live test).
    timed = any(e.type == "WEATHER" and _rain_said_when(e) for e in unique)
    unique = [e for e in unique if not (timed and e.type == "WEATHER" and not _rain_said_when(e))]
    drafts = [EventDraft(**e.model_dump()) for e in unique]
    known = [d for d in drafts if d.type != "UNKNOWN"]
    if any(w in wishes for w in _FATIGUE_WISHES) and not any(d.type == "FATIGUE" for d in known):
        known.append(EventDraft(type="FATIGUE"))
    if known:
        drafts = known
    elif wishes:
        drafts = []  # a wish alone is a complete answer ("실내에 있고 싶어요")
    else:
        drafts = drafts[:1] or [EventDraft(type="UNKNOWN")]
    return tuple(drafts[:MAX_ITEMS]), wishes


def respond(
    drafts: Sequence[EventDraft],
    wishes: Sequence[Wish],
    *,
    now: int,
    location_id: str,
    activities: Sequence[Activity],
    holds: Sequence[HoldChip] = (),
) -> InterpretResponse:
    items = tuple(
        build_item(d, now=now, location_id=location_id, activities=activities) for d in drafts
    )
    events = built_events(items)
    wishes = tuple(dict.fromkeys(wishes))
    # A place to add ("도쿄타워 꼭 보고 싶어") is picked on the map, so it does not hold up the rest
    # of the sentence (QA 2026-12-07: a moved booking waited on it). Its item stays, with the
    # "지도에서 고르기" button; alone, it is still the question.
    open_items = [
        i
        for i in items
        if i.event is None
        and not (events and i.question is not None and i.question.kind == "add_place")
    ]
    wish_chips = tuple(WishChip(wish=w, text=WISH_CHIPS[w]) for w in wishes if w in WISH_CHIPS)
    chips = (
        *(i.chip for i in items if i.event is not None and i.chip),
        *(c.text for c in wish_chips),
    )
    # Ready when every event is built and there is something to act on. A wish alone ("실내에
    # 있고 싶어요") still needs an event for the engine: "from now", nothing else happened.
    holds = tuple(holds)
    # A hold alone ("파르코는 짧게 봐도 돼") is like a wish alone: the day goes on from now with it.
    if not open_items and not events and (wishes or holds):
        return _wish_only(wishes, now, location_id, chips, wish_chips).model_copy(
            update={"holds": holds}
        )
    ok = not open_items and bool(events)
    return InterpretResponse(
        status="ok" if ok else "needs_input",
        event=events[0] if events and ok else None,
        events=events,
        items=items,
        wishes=wishes,
        chips=chips,
        wish_chips=wish_chips,
        problem=None if ok else _problem(open_items[0] if open_items else None),
        holds=holds,
    )


def _wish_only(
    wishes: tuple[Wish, ...],
    now: int,
    location_id: str,
    chips: tuple[str, ...],
    wish_chips: tuple[WishChip, ...],
) -> InterpretResponse:
    # No event was said: the day goes on from now (a delay of zero), shaped by the wishes.
    event = DelayEvent(occurred_at=now, location_id=location_id, start_time=now)
    return InterpretResponse(
        status="ok",
        event=event,
        events=(event,),
        items=(),
        wishes=wishes,
        chips=chips,
        wish_chips=wish_chips,
    )


def _problem(item: InterpretItem | None) -> InterpretProblem:
    question = item.question if item is not None else None
    if question is None:
        return InterpretProblem(code="UNKNOWN_TYPE", detail="어떤 일이 있었나요?")
    if question.kind == "add_place":
        code = "UNSUPPORTED"
    else:
        code = _PROBLEM_CODE.get(question.field, "MISSING_FIELD")
    return InterpretProblem(code=code, detail=question.text, candidates=question.candidates)


_TYPE_QUESTION = Question(
    field="type", kind="type", text="어떤 일이 있었나요? 아래에서 골라 주세요."
)


def interpret_disruption(req: InterpretRequest, provider: LLMProvider) -> InterpretResponse:
    try:
        message = interpret(provider, req.text)
    except LLMOutputError:
        item = InterpretItem(draft=EventDraft(type="UNKNOWN"), question=_TYPE_QUESTION)
        problem = InterpretProblem(code="LLM_FAILED", detail=_TYPE_QUESTION.text)
        return InterpretResponse(status="needs_input", event=None, items=(item,), problem=problem)
    drafts, wishes = drafts_from(message, req.text)
    holds = holds_from(message, req.text, req.activities)
    if holds and all(d.type == "UNKNOWN" for d in drafts):
        drafts = ()  # "파르코는 짧게 봐도 돼" alone is a complete answer, like a wish alone
    return respond(
        drafts,
        wishes,
        now=req.now,
        location_id=req.location_id,
        activities=req.activities,
        holds=holds,
    )


def build_disruption(req: BuildRequest) -> InterpretResponse:
    return respond(
        req.drafts,
        req.wishes,
        now=req.now,
        location_id=req.location_id,
        activities=req.activities,
    )
