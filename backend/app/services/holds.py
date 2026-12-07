"""What the traveller said about single pieces for this change (decision 2026-12-07).

"라멘집은 다른 데로 바꾸긴 싫어" (keep_place) and "파르코는 짧게 봐도 돼" (may_cut) came back from the
live test as nothing at all: the patch still swapped the ramen and kept the shopping whole. They
are not events and not engine rules, so they are applied here, outside the engine (invariant 1):
- may_cut: the piece counts as "선택" for this change, so the engine cuts it first. The user's own
  words for this hole, even on a "꼭" piece; the trip's grades are not changed.
- keep_place: no searched stand-in for it (services/patch_search skips it).
A piece the user skips (SKIP -> a closure by_user) gets both.
"""

from collections.abc import Iterable

from app.schemas.enums import Tier
from app.schemas.events import ClosureEvent
from app.schemas.recovery import RecoveryInput


def skipped(inp: RecoveryInput) -> frozenset[str]:
    return frozenset(e.activity_id for e in inp.events if isinstance(e, ClosureEvent) and e.by_user)


def no_stand_in(inp: RecoveryInput, keep_place: Iterable[str]) -> frozenset[str]:
    """Pieces never swapped for a searched place: said so, or taken out by the user."""
    return frozenset(keep_place) | skipped(inp)


def apply_may_cut(inp: RecoveryInput, may_cut: Iterable[str]) -> RecoveryInput:
    """The input with the named pieces (and the skipped ones) at the "선택" tier."""
    ids = frozenset(may_cut) | skipped(inp)
    if not ids:
        return inp
    prefs = tuple(
        p.model_copy(update={"tier": Tier.OPTIONAL}) if p.activity_id in ids else p
        for p in inp.preferences
    )
    return inp.model_copy(update={"preferences": prefs})
