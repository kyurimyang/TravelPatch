"""Coordinates of places looked up again and again (the hotel, on every place search), so that
Google is asked once instead of once per call (2026-11-28: registering a 26-place trip spent 26
Place Details calls on the same hotel, and the daily Place Details limit ran out).

Order: this process's memory, then the `places` table (services/place_cache), then Google.
Only the place_id and its coordinates are kept, for at most COORD_TTL (29 days), as Google's
terms allow (decision 2026-11-16); names and opening hours are never kept here.

The table is optional: without Supabase (tests, a server with no DB keys) or when it fails,
the memory layer still works and the search still runs. I/O stays out of the engine.
"""

import logging
from collections.abc import Callable
from datetime import UTC, datetime
from threading import Lock

from app.schemas.place import Place
from app.services.place_cache import COORD_TTL, is_fresh

log = logging.getLogger(__name__)

Coords = tuple[float, float]
# The table, as two functions so tests need no Supabase: load(id, now) -> Place | None, and
# save(place, now). services/place_cache supplies the real ones (see `table_store`).
Load = Callable[[str, datetime], Place | None]
Save = Callable[[Place, datetime], None]


class CoordCache:
    def __init__(self, load: Load | None = None, save: Save | None = None) -> None:
        self._load, self._save = load, save
        self._memory: dict[str, Place] = {}
        self._lock = Lock()

    def get(
        self, place_id: str, fetch: Callable[[str], Coords], now: datetime | None = None
    ) -> Coords:
        """The place's coordinates; `fetch` (the Google call) runs only when no layer has fresh
        ones. Errors from `fetch` pass through; errors from the table are logged and skipped."""
        at = now if now is not None else datetime.now(UTC)
        with self._lock:
            hit = self._memory.get(place_id)
        if hit is not None and is_fresh(hit, at):
            return hit.lat, hit.lng  # type: ignore[return-value]  # is_fresh: both set

        stored = self._from_table(place_id, at)
        if stored is not None:
            self._remember(stored)
            return stored.lat, stored.lng  # type: ignore[return-value]

        lat, lng = fetch(place_id)
        place = Place(place_id=place_id, lat=lat, lng=lng, fetched_at=at)
        self._remember(place)
        if self._save is not None:
            try:
                self._save(place, at)
            except Exception:  # the cache is a saving, never a reason to fail
                log.warning("could not save coordinates of %s", place_id, exc_info=True)
        return lat, lng

    def _remember(self, place: Place) -> None:
        with self._lock:
            self._memory[place.place_id] = place

    def _from_table(self, place_id: str, at: datetime) -> Place | None:
        if self._load is None:
            return None
        try:
            place = self._load(place_id, at)
        except Exception:  # same: a broken table means asking Google, not failing
            log.warning("could not read cached coordinates of %s", place_id, exc_info=True)
            return None
        return place if place is not None and is_fresh(place, at) else None


def table_store() -> tuple[Load, Save] | None:
    """load/save on the Supabase `places` table, or None when the DB keys are not set."""
    from app.db.client import MissingConfigError, get_client  # only imported when used
    from app.services import place_cache

    try:
        client = get_client()
    except MissingConfigError:
        return None

    def load(place_id: str, at: datetime) -> Place | None:
        return place_cache.get_places(client, [place_id], now=at).get(place_id)

    def save(place: Place, at: datetime) -> None:
        place_cache.save_places(client, [place], now=at)

    return load, save


__all__ = ["COORD_TTL", "CoordCache", "table_store"]
