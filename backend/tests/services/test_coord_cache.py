from datetime import UTC, datetime, timedelta

import pytest

from app.schemas.place import Place
from app.services.coord_cache import COORD_TTL, CoordCache
from app.services.places_client import PlacesError

NOW = datetime(2026, 11, 28, 12, 0, tzinfo=UTC)


class Google:
    def __init__(self, answer=(35.0, 139.0)) -> None:
        self.answer, self.calls = answer, 0

    def __call__(self, place_id: str):
        self.calls += 1
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer


def test_second_lookup_comes_from_memory():
    cache, google = CoordCache(), Google()
    assert cache.get("hotel", google, NOW) == (35.0, 139.0)
    assert cache.get("hotel", google, NOW + timedelta(hours=5)) == (35.0, 139.0)
    assert google.calls == 1


def test_coordinates_older_than_the_limit_are_fetched_again():
    """Google's terms: coordinates kept at most 30 days (we use 29)."""
    cache, google = CoordCache(), Google()
    cache.get("hotel", google, NOW)
    cache.get("hotel", google, NOW + COORD_TTL)
    assert google.calls == 2


def test_the_table_answers_before_google_and_is_filled_after_it():
    table: dict[str, Place] = {}
    cache = CoordCache(
        load=lambda pid, at: table.get(pid), save=lambda p, at: table.update({p.place_id: p})
    )
    google = Google()
    cache.get("hotel", google, NOW)
    assert table["hotel"].lat == 35.0  # saved for the next process
    fresh = CoordCache(load=lambda pid, at: table.get(pid), save=lambda p, at: None)
    assert fresh.get("hotel", google, NOW) == (35.0, 139.0)
    assert google.calls == 1  # the restarted server did not ask Google


def test_an_expired_table_row_is_not_used():
    old = Place(place_id="hotel", lat=1.0, lng=2.0, fetched_at=NOW - COORD_TTL)
    cache, google = CoordCache(load=lambda pid, at: old, save=lambda p, at: None), Google()
    assert cache.get("hotel", google, NOW) == (35.0, 139.0)
    assert google.calls == 1


def test_a_failing_table_never_stops_the_lookup():
    def broken(*_):
        raise RuntimeError("db down")

    cache, google = CoordCache(load=broken, save=broken), Google()
    assert cache.get("hotel", google, NOW) == (35.0, 139.0)


def test_a_google_failure_is_not_cached():
    cache = CoordCache()
    with pytest.raises(PlacesError):
        cache.get("hotel", Google(PlacesError("HTTP 429")), NOW)
    assert cache.get("hotel", Google(), NOW) == (35.0, 139.0)
