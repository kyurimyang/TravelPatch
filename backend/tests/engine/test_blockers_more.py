"""More causes of "no plan" the detector names (sweep 2026-12-03).

A mass run of random Prague days left 43 of 1500 no-plan days with no reason given. Each test
also checks the cause is certain: the engine finds no plan either.
"""

from app.engine.conflict_detector import find_blockers
from app.engine.recover import recover
from app.schemas.enums import Tier
from app.schemas.events import DelayEvent, ExtendEvent, WeatherEvent
from app.schemas.recovery import RecoveryInput
from tests.engine.helpers import load_scenario_a


def _kinds(inp: RecoveryInput) -> set[tuple[str, str]]:
    return {(b.kind, b.activity_id) for b in find_blockers(inp)}


def _with(inp: RecoveryInput, act_id: str, **update: object) -> RecoveryInput:
    acts = tuple(a.model_copy(update=update) if a.id == act_id else a for a in inp.activities)
    return inp.model_copy(update={"activities": acts})


def _travel(inp: RecoveryInput, a: str, b: str) -> int:
    return next(t.minutes for t in inp.travel if {t.a, t.b} == {a, b})


def test_a_must_that_closes_before_there_is_room_for_it() -> None:
    # Meiji (must, 40 min at least) closes at 11:40; delayed until 11:00 at the hotel.
    inp = _with(load_scenario_a(), "meiji", close_at=700)
    assert ("out_of_reach", "meiji") in _kinds(inp)
    assert recover(inp) == []


def test_a_must_outdoors_with_rain_all_the_rest_of_the_day() -> None:
    base = load_scenario_a()
    rain = WeatherEvent(occurred_at=660, location_id=base.event.location_id, start_time=660)
    inp = base.model_copy(update={"event": rain, "more_events": (), "substitutes": ()})
    assert ("outdoor_in_rain", "meiji") in _kinds(inp)
    assert recover(inp) == []


def test_a_short_shower_leaves_room_and_blocks_nothing() -> None:
    base = load_scenario_a()
    rain = WeatherEvent(
        occurred_at=660, location_id=base.event.location_id, start_time=660, end_time=720
    )
    inp = base.model_copy(update={"event": rain, "more_events": (), "substitutes": ()})
    assert ("outdoor_in_rain", "meiji") not in _kinds(inp)


def test_too_late_to_get_back_with_something_still_to_do() -> None:
    base = load_scenario_a()
    back = _travel(base, "meiji", "hotel")
    t = 1320 - back + 5
    late = DelayEvent(occurred_at=t, location_id="meiji", start_time=t)
    inp = base.model_copy(update={"event": late, "more_events": ()})
    assert ("past_deadline", "meiji") in _kinds(inp)
    assert recover(inp) == []


def test_too_late_with_nothing_that_must_happen_is_not_a_blocker() -> None:
    # Dropping everything left is a plan: the back-at-hotel time only holds pieces in the plan.
    base = load_scenario_a()
    back = _travel(base, "meiji", "hotel")
    t = 1320 - back + 5
    late = DelayEvent(occurred_at=t, location_id="meiji", start_time=t)
    loose = tuple(p.model_copy(update={"tier": Tier.OPTIONAL}) for p in base.preferences)
    inp = base.model_copy(update={"event": late, "more_events": (), "preferences": loose})
    assert ("past_deadline", "meiji") not in _kinds(inp)
    assert recover(inp)


def test_an_extension_runs_into_a_later_booking() -> None:
    # One more hour at the cafe (planned to 16:35) runs into the sky booking at 17:00.
    base = load_scenario_a()
    ext = ExtendEvent(occurred_at=960, location_id="cafe", activity_id="cafe", extra_minutes=60)
    inp = base.model_copy(update={"event": ext, "more_events": ()})
    blockers = [b for b in find_blockers(inp) if b.kind == "extension_blocked"]
    room = 1020 - _travel(base, "cafe", "sky") - 995
    assert [(b.activity_id, b.max_extra_minutes) for b in blockers] == [("cafe", room // 5 * 5)]
    assert recover(inp) == []
