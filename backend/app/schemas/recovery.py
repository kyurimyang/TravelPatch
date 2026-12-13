from typing import Literal

from pydantic import Field, model_validator

from app.schemas.enums import EventType, Op, ReasonType, Wish
from app.schemas.events import DelayEvent, DisruptionEvent
from app.schemas.models import (
    HOTEL_ID,
    MAX_ACTIVITIES,
    MINUTES_PER_DAY,
    START_ID,
    Activity,
    Day,
    Preference,
    Substitute,
    TravelTime,
    _Frozen,
)


class Slot(_Frozen):
    start: int = Field(ge=0, le=MINUTES_PER_DAY)
    end: int = Field(ge=0, le=MINUTES_PER_DAY)

    @model_validator(mode="after")
    def _check_order(self) -> "Slot":
        if self.end <= self.start:
            raise ValueError("end must be after start")
        return self


class ReasonData(_Frozen):
    """The solver's own numbers behind a change. Sentences are filled from these and never
    invented (CLAUDE.md rule 5). Which fields are set depends on the reason type."""

    forced_by: tuple[str, ...] = ()  # binding: validator kinds that rule out the original slot
    value: int | None = None  # value: the activity's tier weight
    minutes_saved: int | None = None  # value: minutes the cut frees for the rest of the day
    value_lost: float | None = None  # value: weight x share of the activity that is lost


class RecoveryChange(_Frozen):
    activity_id: str
    op: Op
    before: Slot | None = None
    after: Slot | None = None
    reason_type: ReasonType | None = None  # None = kept, or no reason could be established
    reason_data: ReasonData | None = None
    substitute_id: str | None = None  # set exactly when op is SUBSTITUTE
    needs_check: bool = False  # unknown to us: tell the user to check on site

    @model_validator(mode="after")
    def _check_slots_match_op(self) -> "RecoveryChange":
        if self.op == Op.ADD:
            ok = self.before is None and self.after is not None
        elif self.op == Op.DROP:
            ok = self.before is not None and self.after is None
        elif self.op == Op.KEEP:
            ok = self.before is not None and self.before == self.after
        else:
            ok = self.before is not None and self.after is not None
        if not ok:
            raise ValueError(f"before/after do not match op={self.op}")
        if (self.op == Op.SUBSTITUTE) != (self.substitute_id is not None):
            raise ValueError("substitute_id is required for, and only for, op=substitute")
        return self


class Blocker(_Frozen):
    """A hard constraint that on its own rules out every plan (why recover() came back empty).

    Only certain causes are reported; an empty list means "no single cause found".
    """

    kind: Literal[
        "reserved_in_past",
        "reserved_in_rain",
        "extension_blocked",
        "closed_no_substitute",  # a must is closed and no substitute place was found
        "reservations_clash",  # two fixed bookings cannot both be kept (travel included)
        "meal_out_of_reach",  # a must meal cannot start inside its window (blocking_time = end)
        "out_of_reach",  # no room left for its shortest length (blocking_time = latest end)
        "outdoor_in_rain",  # outdoors, and rain covers all the room it has
        "past_deadline",  # back at the hotel too late even now (activity_id = where the user is)
    ]
    activity_id: str
    blocking_time: int | None = None  # the time that cannot move (a reservation)
    max_extra_minutes: int | None = None  # extension_blocked: the most that would still fit


class RcBreakdown(_Frozen):
    d_drop: float = 0.0
    d_shrink: float = 0.0
    d_sub: float = 0.0
    d_order: float = 0.0
    d_time: float = 0.0
    d_move: float = 0.0
    d_intent: float = 0.0
    d_changed: float = 0.0
    d_outdoor: float = 0.0  # only with the "indoor" wish: share of outdoor pieces still outdoors


class RecoveryResult(_Frozen):
    strategy: str
    changes: tuple[RecoveryChange, ...]
    rc_total: float
    rc_breakdown: RcBreakdown
    preservation_rate: float = Field(ge=0.0, le=1.0)
    violations: int = Field(ge=0)
    solver_ms: int = Field(ge=0)


class Relaxation(_Frozen):
    """With no plan at all: one "꼭" (must) activity that, taken down to "좋음" (nice), lets a
    valid plan exist. Only a suggestion: the client asks again with that tier, so the plan the
    user sees still comes from the normal solve + validate path."""

    activity_id: str
    preservation_rate: float = Field(ge=0.0, le=1.0)  # of the best plan found that way


class RecoveryResponse(_Frozen):
    """What the API returns: the candidates, or, when none exists, the blockers explaining why
    and the relaxations that would make a plan possible."""

    candidates: tuple[RecoveryResult, ...]
    blockers: tuple[Blocker, ...] = ()
    relaxations: tuple[Relaxation, ...] = ()
    # The input the candidates were computed from. It differs from the request when the server
    # added substitutes for a closure; the client sends this one back (restore, re-run) so the
    # same substitutes are used again instead of a new search.
    used_input: "RecoveryInput | None" = None
    # A stand-in was wanted but could not be searched (Google's limit or an error, or the day's
    # quota): a piece may be dropped only for that reason, so the screen says so.
    search_failed: bool = False


# Caps on one day's size (MAX_ACTIVITIES: models.py), so an oversized request cannot hold
# the server for long.
MAX_SUBSTITUTES = 48
# One sentence rarely says more than three things; a cap keeps the solve small.
MAX_MORE_EVENTS = 4


class RecoveryInput(_Frozen):
    day: Day
    activities: tuple[Activity, ...] = Field(max_length=MAX_ACTIVITIES)
    preferences: tuple[Preference, ...] = Field(max_length=MAX_ACTIVITIES)
    # Every pair of nodes: activities + substitutes + hotel + start (+ a must-visit place).
    travel: tuple[TravelTime, ...] = Field(
        max_length=(MAX_ACTIVITIES + MAX_SUBSTITUTES + 3)
        * (MAX_ACTIVITIES + MAX_SUBSTITUTES + 2)
        // 2
    )
    event: DisruptionEvent
    substitutes: tuple[Substitute, ...] = Field(default=(), max_length=MAX_SUBSTITUTES)
    # More events from the same moment ("비가 오고, 예약이 당겨졌고, 점심은 대기 40분"), stacked
    # on `event` (decision 2026-11-26). Empty for a single event, so old inputs are unchanged.
    # Same occurred_at and location_id as `event`; MUST_VISIT only as `event` itself.
    more_events: tuple[DisruptionEvent, ...] = Field(default=(), max_length=MAX_MORE_EVENTS)
    wishes: tuple[Wish, ...] = Field(default=(), max_length=len(Wish))
    # Pieces the user brought back with "살리기" (decision 2026-12-03): never dropped again in
    # this hole, so a later lock or restore builds on them. Carried in `used_input` like locks.
    keep_ids: tuple[str, ...] = Field(default=(), max_length=MAX_ACTIVITIES)

    @property
    def events(self) -> tuple[DisruptionEvent, ...]:
        return (self.event, *self.more_events)

    @property
    def now(self) -> int:
        # A delayed user can move again at start_time (the latest of them); else occurred_at.
        delays = [ev.start_time for ev in self.events if isinstance(ev, DelayEvent)]
        return max(delays) if delays else self.event.occurred_at

    @model_validator(mode="after")
    def _check_references(self) -> "RecoveryInput":
        ids = [a.id for a in self.activities]
        if len(set(ids)) != len(ids):
            raise ValueError("duplicate activity id")
        pref_ids = [p.activity_id for p in self.preferences]
        if len(set(pref_ids)) != len(pref_ids):
            raise ValueError("duplicate preference for an activity")
        if set(pref_ids) != set(ids):
            raise ValueError("every activity needs exactly one preference")
        unknown_keep = set(self.keep_ids) - set(ids)
        if unknown_keep:
            raise ValueError(f"keep_ids references unknown activity: {sorted(unknown_keep)}")
        target = getattr(self.event, "activity_id", None)
        if target is not None and self.event.type != "MUST_VISIT" and target not in ids:
            raise ValueError(f"event references unknown activity: {target}")
        self._check_more_events(ids)
        self._check_substitutes(ids)
        self._check_travel_table(ids, target)
        return self

    def _check_more_events(self, ids: list[str]) -> None:
        first = self.event
        seen: set[tuple[str, str]] = set()
        for ev in self.events:
            if ev.occurred_at != first.occurred_at or ev.location_id != first.location_id:
                raise ValueError("all events must share occurred_at and location_id")
            if ev is not first and ev.type == EventType.MUST_VISIT:
                raise ValueError("MUST_VISIT can only be the main event")
            target = getattr(ev, "activity_id", None)
            if target is None or ev.type == EventType.MUST_VISIT:
                continue
            if target not in ids:
                raise ValueError(f"event references unknown activity: {target}")
            if (ev.type, target) in seen:
                raise ValueError(f"two {ev.type} events for {target}")
            seen.add((ev.type, target))
        if len(set(self.wishes)) != len(self.wishes):
            raise ValueError("duplicate wish")

    def _check_substitutes(self, ids: list[str]) -> None:
        sub_ids = [s.id for s in self.substitutes]
        if len(set(sub_ids)) != len(sub_ids) or set(sub_ids) & {HOTEL_ID, START_ID, *ids}:
            raise ValueError("substitute ids must be unique and differ from every other node")
        unknown = {s.replaces for s in self.substitutes} - set(ids)
        if unknown:
            raise ValueError(f"substitute replaces unknown activity: {sorted(unknown)}")

    def _check_travel_table(self, ids: list[str], target: str | None) -> None:
        nodes = {HOTEL_ID, *ids, *(s.id for s in self.substitutes)}
        if self.day.has_start:
            nodes.add(START_ID)
        if self.event.type == "MUST_VISIT" and target is not None:
            nodes.add(target)
        if self.event.location_id not in nodes:
            raise ValueError(f"unknown current location: {self.event.location_id}")
        seen: set[frozenset[str]] = set()
        for t in self.travel:
            pair = frozenset((t.a, t.b))
            if len(pair) != 2 or not pair <= nodes:
                raise ValueError(f"bad travel pair: {t.a}-{t.b}")
            if pair in seen:
                raise ValueError(f"duplicate travel pair: {t.a}-{t.b}")
            seen.add(pair)
        expected = len(nodes) * (len(nodes) - 1) // 2
        if len(seen) != expected:
            raise ValueError(f"travel table incomplete: {len(seen)} of {expected} pairs")


class RecoveryRequest(RecoveryInput):
    """POST /recoveries: the day as planned, plus the activities already visited (decision
    2026-11-22). The server takes those out before the engine (services/visited.py); the
    response's used_input is what remains. Without `visited` it is a plain RecoveryInput."""

    visited: tuple[str, ...] = ()
    # What the traveller said about single pieces (decision 2026-12-07, InterpretResponse.holds):
    # keep_place = never swapped for a searched stand-in; may_cut = "선택" tier for this change.
    # Applied by the server before the engine (services/holds.py); used_input shows the result.
    keep_place: tuple[str, ...] = ()
    may_cut: tuple[str, ...] = ()

    def plan(self) -> RecoveryInput:
        return RecoveryInput.model_validate(
            self.model_dump(exclude={"visited", "keep_place", "may_cut"})
        )


class SideEffect(_Frozen):
    """Another activity whose change differs once X is kept."""

    activity_id: str
    before: RecoveryChange  # in the candidate the user was looking at
    after: RecoveryChange  # in the plan where X is kept


class Counterfactual(_Frozen):
    restored_id: str
    result: RecoveryResult
    d_preservation: float  # new - old; positive: more of the plan survives
    d_rc: float  # new - old under the same weights; positive: costlier
    side_effects: tuple[SideEffect, ...]  # ordered by activity id


class LockRequest(_Frozen):
    """ "Leave these pieces as they were": recompute with them held at their original slots."""

    input: RecoveryInput
    activity_ids: tuple[str, ...] = Field(min_length=1, max_length=MAX_ACTIVITIES)


class RestoreRequest(_Frozen):
    """ "What if I keep X?" The candidate is recomputed from the input on the server, so a
    client can never hand us a plan the validator has not seen."""

    input: RecoveryInput
    strategy: str  # which candidate the user is looking at
    activity_id: str  # a dropped activity in that candidate


class RestoreResponse(_Frozen):
    counterfactual: Counterfactual | None  # None: no valid plan keeps X
    # The input with X added to keep_ids: sent back by the client for the next restore or lock,
    # so this restore is not lost (2026-12-03). None when there is no plan that keeps X.
    used_input: "RecoveryInput | None" = None
    # With no plan that keeps X: why, from the engine only (design review 2026-12-12: "살리기"
    # ended with no reason). Blockers are certain causes with X kept; when there are none, the
    # relaxations name a "must" that, loosened, lets X in. Both empty: no single cause found.
    blockers: tuple[Blocker, ...] = ()
    relaxations: tuple[Relaxation, ...] = ()
