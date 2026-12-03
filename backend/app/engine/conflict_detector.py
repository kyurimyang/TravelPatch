"""Name the hard constraints that make a day impossible to recover.

Pure and independent of the solver: it reads the input only. Everything reported is certain
(a reported blocker means no valid plan exists); anything it cannot prove is left out, so an
empty result means "no single cause found", not "solvable". Only activities that cannot be
dropped can block: must tier, the one the user asked to extend, one brought back with "살리기"
(keep_ids) or an essential piece that is not closed (decision 2026-12-03, as the solver).
"""

from itertools import pairwise

from app.engine.constraint_builder import solver_view
from app.engine.presets import MEAL_WINDOW_MINUTES
from app.schemas.enums import Category, Tier
from app.schemas.events import ClosureEvent, ExtendEvent, WaitEvent, WeatherEvent
from app.schemas.models import HOTEL_ID, MINUTES_PER_DAY, Activity
from app.schemas.recovery import Blocker, RecoveryInput

STEP = 5


def find_blockers(inp: RecoveryInput) -> list[Blocker]:
    inp = solver_view(inp)  # a moved booking is explained at its new time
    ev = inp.event
    table = {frozenset((t.a, t.b)): t.minutes for t in inp.travel}

    def travel(a: str, b: str) -> int:
        return 0 if a == b else table[frozenset((a, b))]

    closures = {e.activity_id for e in inp.events if isinstance(e, ClosureEvent)}
    # Never dropped by the solver. A closed essential with no stand-in may go, so it is not here.
    musts = (
        {p.activity_id for p in inp.preferences if p.tier == Tier.MUST}
        | set(inp.keep_ids)
        | {a.id for a in inp.activities if a.essential and a.id not in closures}
    )
    extensions = {e.activity_id: e for e in inp.events if isinstance(e, ExtendEvent)}
    rains = [e for e in inp.events if isinstance(e, WeatherEvent)]
    out: list[Blocker] = []

    for a in sorted(inp.activities, key=lambda a: a.id):
        if (a.id not in musts and a.id not in extensions) or a.reservation_time is None:
            continue
        if a.id == ev.location_id:
            continue  # the user is already there
        if any(s.replaces == a.id for s in inp.substitutes):
            continue  # a stand-in has no booking: it may go later or indoors (sweep 2026-12-03)
        r = a.reservation_time
        if r < inp.now + travel(ev.location_id, a.id):
            out.append(Blocker(kind="reserved_in_past", activity_id=a.id, blocking_time=r))
        elif a.outdoor is True:  # unknown (None) is not blocked
            length = a.planned_end - a.planned_start
            for rain in rains:
                rain_end = rain.end_time if rain.end_time is not None else MINUTES_PER_DAY
                if r < rain_end and r + length > rain.start_time:
                    out.append(Blocker(kind="reserved_in_rain", activity_id=a.id, blocking_time=r))
                    break

    # Closed, cannot be dropped, and nothing to stand in for it: no plan can exist.
    # With any substitute it is not certain (one may fit), so nothing is reported then.
    closed = sorted({e.activity_id for e in inp.events if isinstance(e, ClosureEvent)})
    for aid in closed:
        if aid in musts and not any(s.replaces == aid for s in inp.substitutes):
            out.append(Blocker(kind="closed_no_substitute", activity_id=aid))

    out += _reservation_clashes(inp, musts, extensions, travel)
    meals = _meals_out_of_reach(inp, musts, travel)
    out += meals
    out += _out_of_reach(inp, musts, closures, {b.activity_id for b in meals}, travel)
    out += _past_deadline(inp, musts, travel)

    for aid in sorted(extensions):
        target = next(a for a in inp.activities if a.id == aid)
        most = _max_extra(inp, target, travel)
        if most < extensions[aid].extra_minutes:
            out.append(
                Blocker(kind="extension_blocked", activity_id=target.id, max_extra_minutes=most)
            )
    return out


def _max_extra(inp: RecoveryInput, a: Activity, travel) -> int:
    """Upper bound on the extension: ignores other activities, so a shortfall is certain."""
    ev = inp.event
    planned = a.planned_end - a.planned_start
    if ev.location_id == a.id:
        start = a.planned_start  # already started: the start cannot move
    elif a.reservation_time is not None:
        start = a.reservation_time
    else:
        start = max(inp.now + travel(ev.location_id, a.id), a.open_at or 0)
    latest_end = inp.day.end_deadline - travel(a.id, HOTEL_ID)
    if a.close_at is not None:
        latest_end = min(latest_end, a.close_at)
    # A booking later in the day that cannot move or be dropped bounds it too (sweep 2026-12-03:
    # a museum stretched into a booked dinner had no explanation).
    musts = {p.activity_id for p in inp.preferences if p.tier == Tier.MUST} | set(inp.keep_ids)
    for b in inp.activities:
        r = b.reservation_time
        if b.id != a.id and r is not None and r > start and (b.id in musts or b.essential):
            latest_end = min(latest_end, r - travel(a.id, b.id))
    return max(0, (latest_end - start - planned) // STEP * STEP)


def _reservation_clashes(
    inp: RecoveryInput, musts: set[str], extensions: dict[str, ExtendEvent], travel
) -> list[Blocker]:
    """Two bookings that can neither move nor be dropped, too close for the first to end and the
    traveller to get to the second. Reserved slots keep their length, so this is certain."""
    pinned = sorted(
        (
            a
            for a in inp.activities
            if a.reservation_time is not None and (a.id in musts or a.id in extensions)
        ),
        key=lambda a: (a.reservation_time, a.id),
    )
    out: list[Blocker] = []
    for first, second in pairwise(pinned):
        length = first.planned_end - first.planned_start
        if first.id in extensions:
            length += extensions[first.id].extra_minutes
        if first.reservation_time + length + travel(first.id, second.id) > second.reservation_time:
            out.append(
                Blocker(
                    kind="reservations_clash",
                    activity_id=second.id,
                    blocking_time=second.reservation_time,
                )
            )
    return out


def _meals_out_of_reach(inp: RecoveryInput, musts: set[str], travel) -> list[Blocker]:
    """A must meal (not booked, not under way, nothing to replace it) whose earliest possible
    start is past the end of its window: dropping is forbidden and no start is allowed."""
    ev = inp.event
    replaced = {s.replaces for s in inp.substitutes}
    out: list[Blocker] = []
    for a in sorted(inp.activities, key=lambda a: a.id):
        if (
            a.category != Category.MEAL
            or a.id not in musts
            or a.reservation_time is not None
            or a.id == ev.location_id
            or a.id in replaced
        ):
            continue
        earliest = -(-max(inp.now + travel(ev.location_id, a.id), a.open_at or 0) // STEP) * STEP
        latest = a.planned_start + MEAL_WINDOW_MINUTES
        if earliest > latest:
            out.append(Blocker(kind="meal_out_of_reach", activity_id=a.id, blocking_time=latest))
    return out


def _window(inp: RecoveryInput, a: Activity, travel) -> tuple[int, int]:
    """Earliest start and latest end any plan could give `a`, other pieces ignored (so a window
    too small is certain): arrive from where the user is now, not before it opens and, unless the
    hole may pull pieces ahead, not before its planned start (optimizer_dp, 2026-12-02); end
    before it closes and in time to get back to the hotel."""
    ev = inp.event
    may_pull = any(e.type in ("WEATHER", "RESERVATION_CHANGE") for e in inp.events)
    earliest = max(inp.now + travel(ev.location_id, a.id), a.open_at or 0)
    if not may_pull:
        earliest = max(earliest, a.planned_start)
    earliest = -(-earliest // STEP) * STEP
    latest_end = inp.day.end_deadline - travel(a.id, HOTEL_ID)
    if a.close_at is not None:
        latest_end = min(latest_end, a.close_at)
    return earliest, latest_end


def _out_of_reach(
    inp: RecoveryInput, musts: set[str], closures: set[str], already: set[str], travel
) -> list[Blocker]:
    """A piece that cannot be dropped (not booked, not under way, nothing to replace it) with no
    room left for even its shortest length: its time has passed, or it would close first
    (sweep 2026-12-03: "꼭" pieces inside a 3-hour delay). Outdoors, rain is cut out of the room.
    """
    ev = inp.event
    replaced = {s.replaces for s in inp.substitutes}
    rains = [
        (e.start_time, e.end_time if e.end_time is not None else MINUTES_PER_DAY)
        for e in inp.events
        if isinstance(e, WeatherEvent)
    ]
    waits = {e.activity_id: e.minutes for e in inp.events if isinstance(e, WaitEvent)}
    out: list[Blocker] = []
    for a in sorted(inp.activities, key=lambda a: a.id):
        if (
            a.id not in musts
            or a.id in already
            or a.id in closures
            or a.id == ev.location_id
            or a.id in replaced
        ):
            continue
        earliest, latest_end = _window(inp, a, travel)
        if a.reservation_time is not None:
            # A booking starts at its time (reserved_in_past covers getting there); it may still
            # end too late: moved past the back-at-hotel time, or a queue before it.
            earliest = a.reservation_time
        # A booked slot keeps its planned length (optimizer_dp._durations); others may shrink.
        shortest = (
            a.planned_end - a.planned_start if a.reservation_time is not None else a.min_duration
        )
        if latest_end - earliest < shortest + waits.get(a.id, 0):
            out.append(Blocker(kind="out_of_reach", activity_id=a.id, blocking_time=latest_end))
        elif (
            a.reservation_time is None
            and a.outdoor is True
            and rains
            and _longest_dry(earliest, latest_end, rains) < a.min_duration
        ):
            out.append(Blocker(kind="outdoor_in_rain", activity_id=a.id))
    return out


def _longest_dry(start: int, end: int, rains: list[tuple[int, int]]) -> int:
    """Longest stretch of [start, end) with no rain."""
    best, t = 0, start
    for r_start, r_end in sorted(rains):
        if r_end <= t:
            continue
        if r_start >= end:
            break
        best = max(best, min(r_start, end) - t)
        t = max(t, r_end)
    return max(best, end - t)


def _past_deadline(inp: RecoveryInput, musts: set[str], travel) -> list[Blocker]:
    """Even going straight back from where the user is now misses the back-at-hotel time, and
    something must still be done (a plan that drops everything left is not held to the time)."""
    ev = inp.event
    if not musts & {a.id for a in inp.activities}:
        return []
    back = inp.now + travel(ev.location_id, HOTEL_ID)
    if back > inp.day.end_deadline:
        return [
            Blocker(
                kind="past_deadline", activity_id=ev.location_id, blocking_time=inp.day.end_deadline
            )
        ]
    return []
