"""The traveller's own gaps count as enough to get between two planned pieces.

Travel times missing from the cache are estimates. Where the plan leaves less time than the
estimate, the plan as written looked impossible and one change pushed or cut the whole day.
"""

from itertools import pairwise

from app.schemas.models import TravelTime
from app.schemas.recovery import RecoveryInput


def trust_planned_gaps(inp: RecoveryInput) -> RecoveryInput:
    """A copy of the input for the solver: estimated minutes between consecutive pieces capped at
    the planned gap, and the same saving applied to the legs of their stand-ins. API times are
    kept. The caller keeps the original input, so applying this is never cumulative."""
    table = {frozenset((t.a, t.b)): t for t in inp.travel}
    acts = sorted(inp.activities, key=lambda a: (a.planned_start, a.id))
    saved: dict[frozenset[str], int] = {}
    for a, b in pairwise(acts):
        leg = table.get(frozenset((a.id, b.id)))
        gap = max(0, b.planned_start - a.planned_end)
        if leg is not None and leg.source == "estimate" and leg.minutes > gap:
            saved[frozenset((a.id, b.id))] = leg.minutes - gap
    if not saved:
        return inp
    by_piece: dict[tuple[str, str], int] = {}
    for pair, minutes in saved.items():
        a, b = sorted(pair)
        by_piece[(a, b)] = by_piece[(b, a)] = minutes
    stands_for = {s.id: s.replaces for s in inp.substitutes}

    def capped(t: TravelTime) -> TravelTime:
        if t.source != "estimate":
            return t
        a, b = stands_for.get(t.a, t.a), stands_for.get(t.b, t.b)
        cut = by_piece.get((a, b), 0)
        return t if cut == 0 else t.model_copy(update={"minutes": max(0, t.minutes - cut)})

    return inp.model_copy(update={"travel": tuple(capped(t) for t in inp.travel)})
