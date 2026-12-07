from app.engine.candidate import (
    Discard,
    original_order,
    solve_best,
    solve_candidate,
    strategy_rules,
)
from app.engine.constraint_builder import solver_view
from app.engine.local_search import improve_order, rescue_order
from app.engine.presets import SHOWN_CANDIDATES, STRATEGIES, Strategy
from app.engine.reasons import explain_changes
from app.schemas.enums import EventType, Wish
from app.schemas.recovery import RecoveryInput, RecoveryResult

__all__ = ["Discard", "original_order", "recover", "solve_candidate"]  # re-exported for callers


def recover(
    inp: RecoveryInput,
    strategies: tuple[Strategy, ...] = STRATEGIES,
    max_tries: int | None = None,
    discards: list[Discard] | None = None,
    limit: int | None = SHOWN_CANDIDATES,
    rescue: bool = True,
) -> list[RecoveryResult]:
    """Distinct candidates that passed the independent validator, one per strategy at most.

    Empty list = no valid plan. A strategy that yields the same plan as an earlier one adds
    nothing and is skipped. rc_total uses each strategy's own weights, so it is not
    comparable across candidates; the preservation rate is. solver_ms is left 0: the engine
    never reads the clock, the service layer fills it in.

    The order is searched only for strategies with a search budget (`swaps`/`relocates`:
    balanced and low_travel, decisions 2026-11-18 and 2026-11-22), since it is the slow part;
    the others keep the original order. `max_tries`, when given, replaces both budgets of
    those strategies (0 = keep the original order, 99 = try everything). Budgets are counts,
    not times, so the result stays deterministic.

    `discards`, when given, collects the candidates the validator rejected (for the log).
    `limit` keeps the first candidate and then the ones most unlike those kept (None: all).
    `rescue`: with no plan at all, try a wider order search first (local_search.rescue_order).
    """
    order = original_order(inp)
    results: list[RecoveryResult] = []
    seen: set[tuple] = set()
    for i, strategy in enumerate(strategies):
        if _same_as_earlier(inp, strategy, strategies[:i]):
            continue  # its rules have nothing to act on today: an earlier strategy is identical
        adding = inp.event.type == "MUST_VISIT"
        result = (
            solve_best(inp, strategy, discards=discards)  # the new place at every position
            if adding
            else solve_candidate(inp, strategy, order, discards=discards)
        )
        if result is not None and strategy.searches_order and not adding:
            result = improve_order(inp, strategy, result, max_tries, max_tries)
        if result is None or result.changes in seen:
            continue
        seen.add(result.changes)
        # Reasons only on the final candidates: the search above compares many plans.
        explained = explain_changes(
            inp, result.changes, strategy.min_buffer, **strategy_rules(strategy)
        )
        results.append(result.model_copy(update={"changes": explained}))
    if rescue and not results and inp.event.type != "MUST_VISIT":
        # No plan in the original order for any strategy: a wider order search before saying
        # "no plan" (sweep 2026-12-03). The first strategy that may reorder, by the same rules.
        searcher = next((s for s in strategies if s.searches_order), None)
        rescued = rescue_order(inp, searcher) if searcher is not None else None
        if rescued is not None:
            explained = explain_changes(
                inp, rescued.changes, searcher.min_buffer, **strategy_rules(searcher)
            )
            results.append(rescued.model_copy(update={"changes": explained}))
    if Wish.REST not in inp.wishes and not any(e.type == EventType.FATIGUE for e in inp.events):
        results = [
            r
            for r in results
            if not _just_later(r, results) and not _moves_the_unbroken(r, results)
        ]
    return _most_distinct(results, limit)


def _pieces(r: RecoveryResult) -> dict[str, tuple]:
    """What a candidate keeps, and how long, without when: (dropped, substitute, length)."""
    return {
        c.activity_id: (
            c.after is None,
            c.substitute_id,
            None if c.after is None else c.after.end - c.after.start,
        )
        for c in r.changes
    }


def _moves_the_unbroken(r: RecoveryResult, results: list[RecoveryResult]) -> bool:
    """The relaxed candidate that changes pieces every other candidate leaves alone (QA
    2026-12-07): Shibuya Sky closed at 17:00 and "여유 보존" moved the whole morning up to 55
    minutes later and cut the shopping, only for its 20-minute gaps. With no "쉬고 싶어" and no
    tiredness, nobody asked for that slack, so it is not offered."""
    if r.strategy != "relaxed":
        return False
    others = [k for k in results if k is not r]
    if not others:
        return False
    untouched = {c.activity_id for c in others[0].changes if c.op == "keep"}.intersection(
        *({c.activity_id for c in k.changes if c.op == "keep"} for k in others[1:])
    )
    return any(c.op != "keep" and c.activity_id in untouched for c in r.changes)


def _just_later(r: RecoveryResult, results: list[RecoveryResult]) -> bool:
    """The relaxed candidate that only spreads the same pieces out (decision 2026-11-27): with no
    "쉬고 싶어" it reads as the day moved for no reason, so another candidate already says it."""
    if r.strategy != "relaxed":
        return False
    mine = _pieces(r)
    return any(k is not r and _pieces(k) == mine for k in results)


def _effective(inp: RecoveryInput, strategy: Strategy) -> Strategy:
    """The strategy without rules that cannot act on this day (no booking, no such category)."""
    view = solver_view(inp)  # a moved booking still counts as a booking
    booked = any(a.reservation_time is not None for a in view.activities)
    present = {a.category for a in view.activities}
    return strategy.model_copy(
        update={
            "name": "",
            # Same rules but no order search is still a copy (as before search budgets existed).
            "swaps": 0,
            "relocates": 0,
            "reservation_buffer": strategy.reservation_buffer if booked else 0,
            "no_drop_categories": tuple(c for c in strategy.no_drop_categories if c in present),
            # A heavier drop cost for a category absent today changes nothing either.
            "weights": strategy.weights.model_copy(
                update={
                    "category_drop_factor": tuple(
                        (c, f) for c, f in strategy.weights.category_drop_factor if c in present
                    )
                }
            ),
        }
    )


def _same_as_earlier(inp: RecoveryInput, strategy: Strategy, earlier: tuple[Strategy, ...]) -> bool:
    """Exactly the computation of an earlier strategy: same weights, same effective rules."""
    mine = _effective(inp, strategy)
    return any(_effective(inp, e) == mine for e in earlier)


def shown_distance(a: RecoveryResult, b: RecoveryResult) -> int:
    """How many activities two candidates treat differently (op, slot or place)."""
    key = {c.activity_id: (c.op, c.after, c.substitute_id) for c in b.changes}
    return sum(key.get(c.activity_id) != (c.op, c.after, c.substitute_id) for c in a.changes)


def _most_distinct(results: list[RecoveryResult], limit: int | None) -> list[RecoveryResult]:
    """The first (balanced) candidate, then greedily the one farthest from all kept so far:
    different choices rather than near copies. Ties: higher preservation, then strategy order."""
    if limit is None or len(results) <= limit:
        return results
    kept, rest = results[:1], list(results[1:])
    while len(kept) < limit and rest:
        best = max(
            rest,
            key=lambda r: (
                min(shown_distance(r, k) for k in kept),
                r.preservation_rate,
                -results.index(r),
            ),
        )
        kept.append(best)
        rest.remove(best)
    return kept
