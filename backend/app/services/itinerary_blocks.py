"""Rule step 2a: the parser's block roles -> the day's shape (pure, deterministic).

The parser labels every block activity / transport / lodging / airport (LLM). This module only
reads those labels and the written times; it decides nothing from world knowledge:
- airport blocks at the day's start / end -> the arrival / departure flight,
- transport / lodging blocks at the day's end -> the time the day ends at the hotel,
- transport blocks elsewhere -> legs between two items (the engine computes travel itself,
  so a leg is never an item),
- everything else stays an item, in the order written.
"""

import re
from collections import Counter
from dataclasses import dataclass, field

from app.llm.parser import ParsedItem
from app.schemas.itinerary import DraftFlight, DraftLeg

# Words that mark a transport block's destination as a hotel ("신주쿠 호텔 복귀").
HOTEL_WORD = re.compile(r"호텔|숙소|hotel|hostel|ホテル|旅館", re.IGNORECASE)

_TIME_RE = re.compile(r"^([01]?\d|2[0-3]):([0-5]\d)$")


def minutes_or_none(text: str | None) -> int | None:
    """Minutes since midnight, or None for no time or text that is not a clock time."""
    match = _TIME_RE.match((text or "").strip())
    return None if match is None else int(match.group(1)) * 60 + int(match.group(2))


def squash(text: str) -> str:
    return "".join(text.split()).casefold()


def find_hotel_query(days: list[list[ParsedItem]]) -> str | None:
    """The hotel as written: the place lodging blocks and hotel-bound transport blocks name
    most often. A tie goes to the name written first (deterministic)."""
    counts: Counter[str] = Counter()
    first: dict[str, tuple[int, str]] = {}
    for item in (it for day in days for it in day):
        query = (item.place_query or "").strip()
        if not query:
            continue
        if item.role == "lodging" or (item.role == "transport" and HOTEL_WORD.search(query)):
            key = squash(query)
            counts[key] += 1
            first.setdefault(key, (len(first), query))
    if not counts:
        return None
    best = max(counts, key=lambda k: (counts[k], -first[k][0]))
    return first[best][1]


def _goes_to_hotel(item: ParsedItem, hotel_query: str | None) -> bool:
    query = (item.place_query or "").strip()
    if not query:
        return False
    if hotel_query and squash(hotel_query) == squash(query):
        return True
    return bool(HOTEL_WORD.search(query))


@dataclass
class DayShape:
    items: list[ParsedItem] = field(default_factory=list)
    roles: list[str] = field(default_factory=list)  # "activity" | "lodging" | "airport"
    legs: list[DraftLeg] = field(default_factory=list)
    arrival: DraftFlight | None = None
    departure: DraftFlight | None = None
    end_time: int | None = None


def _leg(item: ParsedItem, after: int | None, before: int | None) -> DraftLeg:
    return DraftLeg(
        after=after,
        before=before,
        start=minutes_or_none(item.start),
        end=minutes_or_none(item.end),
        title=item.title,
        note=item.note,
    )


def written_query(block: ParsedItem) -> str | None:
    """The model's place name, kept only if it is written in the block (title or note), spaces
    aside. Anything else is a guess and is dropped (invariants 4 and 8)."""
    query = (block.place_query or "").strip()
    if not query:
        return None
    written = squash(block.title) + "\n" + squash(block.note or "")
    return query if squash(query) in written else None


def _airport_query(blocks: list[ParsedItem], fallback: ParsedItem | None) -> str | None:
    for block in [*blocks, *([fallback] if fallback else [])]:
        query = written_query(block)
        if query:
            return query
    return None


def _is_point(block: ParsedItem) -> bool:
    """A block written as a single time ("16:20 도착", "18:30 출발"): a take-off or landing."""
    return minutes_or_none(block.start) is not None and minutes_or_none(block.end) is None


def _arrival(blocks: list[ParsedItem]) -> DraftFlight | None:
    # The landing is the last point in time of the run. Points before it are the take-off at
    # home ("10:50 인천 출발"): absorbed, but neither its time nor its airport is the arrival.
    points = [i for i, b in enumerate(blocks) if _is_point(b)]
    at = points[-1] if points else 0
    landing = minutes_or_none(blocks[at].start)
    if landing is None:
        return None
    ready = minutes_or_none(blocks[-1].end)
    return DraftFlight(
        airport_query=_airport_query(blocks[at:], None),
        time=landing,
        buffer_minutes=None if ready is None or ready < landing else ready - landing,
        time_written=True,
        absorbed=tuple(b.title for b in blocks),
    )


def _departure(blocks: list[ParsedItem], before: ParsedItem | None) -> DraftFlight | None:
    at_airport = minutes_or_none(blocks[0].start)
    if at_airport is None:
        return None
    # Read the run while its times go forward. A time that goes back ("다음 날 13:10 인천
    # 도착") is after the flight, in another time zone: absorbed, never the take-off.
    flown: list[ParsedItem] = []
    latest = at_airport
    for block in blocks:
        start = minutes_or_none(block.start)
        if start is not None and start < latest:
            break
        flown.append(block)
        end = minutes_or_none(block.end)
        latest = max(m for m in (latest, start, end) if m is not None)
    # The last point in time ("18:30 출발") is the take-off itself. With none, the last range
    # ("12:00~12:40 탑승 대기") ends before a take-off that is not written.
    points = [b for b in flown if _is_point(b)]
    ends = [m for m in (minutes_or_none(b.end) for b in flown) if m is not None]
    if points:
        take_off, written = minutes_or_none(points[-1].start), True
    elif ends:
        take_off, written = ends[-1], False
    else:
        return None
    if take_off is None or take_off < at_airport:
        return None
    hop = before if before is not None and before.role == "transport" else None
    return DraftFlight(
        airport_query=_airport_query(flown, hop),
        time=take_off,
        buffer_minutes=take_off - at_airport,
        time_written=written,
        absorbed=tuple(b.title for b in blocks),
    )


_CLOCK_RE = re.compile(r"(?<!\d)([01]?\d|2[0-3]):([0-5]\d)(?!\d)")
_AIRPORT_WORDS = ("공항", "airport", "空港")
_FLIGHT_WORDS = ("비행기", "항공", "출국", "탑승", "이륙", "flight", "plane", "boarding")


def _flight_by_transport(block: ParsedItem) -> DraftFlight | None:
    """The day's last block going to an airport for a flight, with the take-off written in it:
    "20:00 하네다 공항 이동 → 22:30 비행기" (QA 2026-12-05: read as a trip to the airport only,
    so the last day ended at the hotel and the flight was lost). The block's start is taken as
    the time at the airport: the earliest it could be, so the flight is never missed."""
    if block.role != "transport":
        return None
    words = f"{block.title}\n{block.note or ''}".casefold()
    if not any(w in words for w in _AIRPORT_WORDS) or not any(w in words for w in _FLIGHT_WORDS):
        return None
    leave = minutes_or_none(block.start)
    if leave is None:
        return None
    end = minutes_or_none(block.end)
    times = [int(h) * 60 + int(m) for h, m in _CLOCK_RE.findall(words)]
    later = [t for t in (*times, *([end] if end is not None else [])) if t > leave]
    if not later:
        return None
    take_off = max(later)
    return DraftFlight(
        airport_query=written_query(block),
        time=take_off,
        buffer_minutes=take_off - leave,
        time_written=True,
        absorbed=(block.title,),
    )


def shape_day(blocks: list[ParsedItem], hotel_query: str | None) -> DayShape:
    shape = DayShape()
    lo, hi = 0, len(blocks)

    while lo < hi and blocks[lo].role == "airport":
        lo += 1
    if lo:
        shape.arrival = _arrival(blocks[:lo])
        if shape.arrival is None:
            lo = 0  # no landing time: keep the blocks as items for the user to fix

    cut = hi
    while cut > lo and blocks[cut - 1].role == "airport":
        cut -= 1
    if cut < hi:
        shape.departure = _departure(blocks[cut:hi], blocks[cut - 1] if cut > lo else None)
        if shape.departure is not None:
            hi = cut
    if shape.departure is None and hi > lo:
        # Kept as the way to the airport (a leg); the flight bounds the day.
        shape.departure = _flight_by_transport(blocks[hi - 1])

    # The tail: transport blocks to the end point, plus (without a flight) lodging blocks
    # back at the hotel. Their last time is when the day ends there.
    tail_roles = ("transport",) if shape.departure else ("transport", "lodging")
    cut = hi
    while cut > lo and blocks[cut - 1].role in tail_roles:
        cut -= 1
    tail, hi = blocks[cut:hi], cut
    if tail and shape.departure is None:
        ends = [minutes_or_none(b.end) or minutes_or_none(b.start) for b in tail]
        shape.end_time = max((m for m in ends if m is not None), default=None)

    pending: list[ParsedItem] = []  # transport blocks waiting for the next item
    body = blocks[lo:hi]
    for k, block in enumerate(body):
        role = block.role
        then_lodging = k + 1 < len(body) and body[k + 1].role == "lodging"
        if role == "transport" and not then_lodging and _goes_to_hotel(block, hotel_query):
            # Going to the hotel mid-day is a stop there ("짐 보관"). Right before a lodging
            # block ("체크인") it is only the way there: that block is the stop.
            role = "lodging"
        if role == "transport":
            pending.append(block)
            continue
        after = len(shape.items) - 1 if shape.items else None
        shape.items.append(block)
        shape.roles.append(role)
        shape.legs.extend(_leg(p, after, len(shape.items) - 1) for p in pending)
        pending = []

    last = len(shape.items) - 1 if shape.items else None
    shape.legs.extend(_leg(p, last, None) for p in pending)
    shape.legs.extend(_leg(b, last, None) for b in tail if b.role == "transport")
    return shape
