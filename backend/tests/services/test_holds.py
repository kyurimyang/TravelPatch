"""What the traveller says about single pieces (decision 2026-12-07, services/holds.py)."""

from app.engine.validator import validate
from app.schemas.enums import Op, Tier
from app.schemas.events import ClosureEvent
from app.services.holds import apply_may_cut, no_stand_in
from app.services.patch_search import recover_with_search
from app.services.recovery_service import run_recovery
from tests.engine.helpers import load_scenario_a


def _tier(inp, aid):
    return next(p.tier for p in inp.preferences if p.activity_id == aid)


def test_may_cut_makes_the_piece_optional_for_this_change_only():
    inp = load_scenario_a()
    cut = apply_may_cut(inp, ["harajuku"])
    assert _tier(cut, "harajuku") == Tier.OPTIONAL
    assert _tier(inp, "harajuku") != Tier.OPTIONAL  # the input itself is untouched
    assert apply_may_cut(inp, []) is inp


def test_a_skipped_piece_is_dropped_even_when_it_was_a_must():
    inp = load_scenario_a()
    must = next(
        p.activity_id for p in inp.preferences if p.tier == Tier.MUST and p.activity_id != "sky"
    )
    skip = inp.model_copy(
        update={
            "event": ClosureEvent(
                occurred_at=530, location_id="hotel", activity_id=must, by_user=True
            )
        }
    )
    skip = apply_may_cut(skip, [])
    assert _tier(skip, must) == Tier.OPTIONAL and must in no_stand_in(skip, [])
    out = run_recovery(skip)
    assert out.candidates
    for r in out.candidates:
        assert next(c for c in r.changes if c.activity_id == must).op == Op.DROP
        assert validate(skip, r.changes) == []


class _Counting:
    def __init__(self):
        self.calls = 0

    def complete_json(self, **_):
        self.calls += 1
        raise AssertionError("no search was expected")


def test_no_search_for_a_piece_the_user_keeps_or_skips():
    inp = load_scenario_a()
    closed = inp.model_copy(
        update={
            "event": ClosureEvent(
                occurred_at=530, location_id="hotel", activity_id="cafe", by_user=True
            )
        }
    )
    provider = _Counting()
    _, out = recover_with_search(closed, provider, object(), keep=no_stand_in(closed, []))
    assert provider.calls == 0 and out.candidates
