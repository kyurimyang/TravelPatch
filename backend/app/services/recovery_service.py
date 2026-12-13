import logging
import math
import time

from app.engine.conflict_detector import find_blockers
from app.engine.counterfactual import restore
from app.engine.presets import strategies_for
from app.engine.recover import Discard, recover
from app.engine.relax import relaxations
from app.schemas.recovery import (
    RecoveryInput,
    RecoveryResponse,
    RecoveryResult,
    RestoreRequest,
    RestoreResponse,
)
from app.services.planned_gaps import trust_planned_gaps
from app.services.substitute_finder import needs_check_ids


def _elapsed_ms(start: float) -> int:
    return math.ceil((time.perf_counter() - start) * 1000)


def _mark_unknown_substitutes(inp: RecoveryInput, result: RecoveryResult) -> RecoveryResult:
    """A plan that goes to a substitute with unknown hours says "check on site" (invariant 8)."""
    unknown = needs_check_ids(inp)
    if not unknown:
        return result
    changes = tuple(
        c.model_copy(update={"needs_check": True}) if c.substitute_id in unknown else c
        for c in result.changes
    )
    return result.model_copy(update={"changes": changes})


log = logging.getLogger(__name__)


def _recover_logged(inp: RecoveryInput) -> list[RecoveryResult]:
    """recover(), writing a warning for each candidate the validator rejected (CLAUDE.md 6).
    One means the solver let a hard constraint through: never silent, never shown to the user."""
    discards: list[Discard] = []
    # "쉬고 싶어요" shows the relaxed candidate first; the set of strategies is the same.
    results = recover(trust_planned_gaps(inp), strategies_for(inp.wishes), discards=discards)
    for d in discards:
        detail = "; ".join(f"{v.kind} {v.activity_id}: {v.detail}" for v in d.violations)
        log.warning("validator rejected the %s candidate: %s", d.strategy, detail)
    return results


def run_recovery(inp: RecoveryInput) -> RecoveryResponse:
    """Call the engine and do what the engine must not: read the clock.

    solver_ms is the time of the whole call (all strategies), copied onto every candidate;
    the engine itself leaves it 0. With no candidate, the blockers say why and the
    relaxations say which single "must" to loosen for a plan to exist.
    """
    start = time.perf_counter()
    results = _recover_logged(inp)
    if not results and any(a.essential for a in inp.activities):
        # The essentials were set by rules, not by the user (services/essential.py): when no plan
        # keeps them all (lunch whose window has passed), the day still gets a patch, as before
        # 2026-12-03, rather than a blocker about a piece the user never marked.
        loose = _without_essentials(inp)
        results = _recover_logged(loose)
        # Plan or not, go on with the loose day: with no plan, the blockers and the relaxations
        # must not point at a piece the user never marked (a train already gone).
        inp = loose
    solver_ms = _elapsed_ms(start)
    candidates = tuple(
        _mark_unknown_substitutes(inp, r.model_copy(update={"solver_ms": solver_ms}))
        for r in results
    )
    blockers = () if candidates else tuple(find_blockers(trust_planned_gaps(inp)))
    relaxed = () if candidates else tuple(relaxations(trust_planned_gaps(inp)))
    return RecoveryResponse(
        candidates=candidates, blockers=blockers, relaxations=relaxed, used_input=inp
    )


def _without_essentials(inp: RecoveryInput) -> RecoveryInput:
    acts = tuple(a.model_copy(update={"essential": False}) for a in inp.activities)
    return inp.model_copy(update={"activities": acts})


def run_restore(req: RestoreRequest) -> RestoreResponse:
    """ "What if I keep X?" for a candidate the user is looking at.

    The candidate is recomputed here from the input, never taken from the client, so the plan
    the counterfactual is measured against has been through the validator too.
    LookupError: the input has no candidate for that strategy. ValueError: X is not dropped in it.
    """
    start = time.perf_counter()
    base = next((r for r in _recover_logged(req.input) if r.strategy == req.strategy), None)
    if base is None:
        raise LookupError(f"no candidate for strategy: {req.strategy}")
    cf = restore(trust_planned_gaps(req.input), base, req.activity_id)
    if cf is not None:
        timed = _mark_unknown_substitutes(
            req.input, cf.result.model_copy(update={"solver_ms": _elapsed_ms(start)})
        )
        cf = cf.model_copy(update={"result": timed})
        # The restore is part of the input from now on (decision 2026-12-03): the next lock or
        # restore starts from it, so X is not dropped again behind the user's back.
        keep = (*req.input.keep_ids, req.activity_id)
        kept = req.input.model_copy(update={"keep_ids": tuple(dict.fromkeys(keep))})
        return RestoreResponse(counterfactual=cf, used_input=kept)
    # No plan keeps X: say why, with X held the way the solver held it.
    held = trust_planned_gaps(req.input)
    held = held.model_copy(
        update={"keep_ids": tuple(dict.fromkeys((*held.keep_ids, req.activity_id)))}
    )
    blockers = tuple(find_blockers(held))
    relaxed = () if blockers else tuple(relaxations(held))
    return RestoreResponse(counterfactual=None, blockers=blockers, relaxations=relaxed)
