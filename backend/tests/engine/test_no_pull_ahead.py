"""A patch never starts a piece earlier than planned (2026-12-02), unless the hole asks for it.

User test: one closed dinner pulled the whole Prague morning 25 minutes ahead (09:00 -> 08:35).
Rain coming or a booking moved earlier still may pull pieces ahead (test_weather, test_multi_events).
"""

from app.engine.recover import recover
from app.schemas.enums import Op
from app.schemas.events import ClosureEvent
from tests.engine.helpers import load_scenario_a


def test_a_closure_moves_nothing_ahead_of_its_planned_start() -> None:
    inp = load_scenario_a()
    acts = sorted(inp.activities, key=lambda a: a.planned_start)
    first = acts[0]
    closed = next(a for a in acts if a.id == "cafe")  # an optional piece in the afternoon
    # Early in the day, before anything started: the cafe is closed.
    now = max(0, first.planned_start - 60)
    event = ClosureEvent(occurred_at=now, location_id=inp.event.location_id, activity_id=closed.id)
    inp = inp.model_copy(update={"event": event, "now": now, "more_events": ()})
    planned = {a.id: a.planned_start for a in inp.activities}

    results = recover(inp)
    assert results, "a closure of one piece must leave a plan"
    for r in results:
        for c in r.changes:
            if c.op in (Op.DROP, Op.SUBSTITUTE) or c.after is None:
                continue
            assert c.after.start >= planned[c.activity_id], (r.strategy, c.activity_id)
