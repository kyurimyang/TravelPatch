"""Essential pieces and restored pieces are never dropped (decision 2026-12-03).

User test, Prague: two hours of oversleeping dropped lunch and the hotel check-in, both "좋음".
Scenario A drops omotesando (nice) on its 2-hour delay, so it stands in for such a piece here.
"""

from app.engine.recover import recover
from app.engine.validator import validate
from app.schemas.enums import Op
from app.schemas.events import ClosureEvent
from app.schemas.recovery import RecoveryInput
from tests.engine.helpers import load_scenario_a, plan

PIECE = "omotesando"


def _essential(inp: RecoveryInput, act_id: str) -> RecoveryInput:
    acts = tuple(
        a.model_copy(update={"essential": True}) if a.id == act_id else a for a in inp.activities
    )
    return inp.model_copy(update={"activities": acts})


def _dropped(inp: RecoveryInput) -> set[str]:
    return {c.activity_id for r in recover(inp) for c in r.changes if c.op == Op.DROP}


def test_scenario_a_drops_the_piece_when_it_is_not_essential() -> None:
    # The baseline the other tests change: without the flag the delay drops it.
    assert PIECE in _dropped(load_scenario_a())


def test_an_essential_piece_is_kept_by_every_candidate() -> None:
    inp = _essential(load_scenario_a(), PIECE)
    results = recover(inp)
    assert results, "keeping one more piece must still leave a plan"
    assert PIECE not in _dropped(inp)


def test_a_restored_piece_is_kept_by_every_candidate() -> None:
    inp = load_scenario_a().model_copy(update={"keep_ids": (PIECE,)})
    assert recover(inp)
    assert PIECE not in _dropped(inp)


def test_validator_rejects_dropping_an_essential_or_restored_piece() -> None:
    for inp in (
        _essential(load_scenario_a(), PIECE),
        load_scenario_a().model_copy(update={"keep_ids": (PIECE,)}),
    ):
        kinds = {(v.kind, v.activity_id) for v in validate(inp, plan(inp))}  # SOLUTION_A drops it
        assert ("no_drop", PIECE) in kinds


def test_a_closed_essential_with_no_stand_in_may_be_dropped() -> None:
    base = _essential(load_scenario_a(), PIECE)
    closure = ClosureEvent(
        occurred_at=base.event.occurred_at, location_id=base.event.location_id, activity_id=PIECE
    )
    inp = base.model_copy(update={"event": closure, "more_events": (), "substitutes": ()})
    kinds = {(v.kind, v.activity_id) for v in validate(inp, plan(inp))}
    assert ("no_drop", PIECE) not in kinds
    assert PIECE in _dropped(inp)
