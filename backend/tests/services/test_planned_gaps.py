import pytest

from app.schemas.recovery import RecoveryInput
from app.services.patch_search import _WatchedPlaces
from app.services.places_client import PlacesError
from app.services.planned_gaps import trust_planned_gaps


def _day(source: str = "estimate") -> RecoveryInput:
    def act(i: str, start: int) -> dict:
        return {
            "id": i,
            "title": i,
            "category": "sightseeing",
            "lat": 35.0,
            "lng": 139.0,
            "planned_start": start,
            "planned_end": start + 60,
            "min_duration": 30,
        }

    legs = [
        ("a", "b", 20),
        ("a", "s", 25),
        ("a", "hotel", 30),
        ("b", "hotel", 30),
        ("b", "s", 5),
        ("s", "hotel", 30),
    ]
    return RecoveryInput.model_validate(
        {
            "day": {
                "id": "d",
                "start_time": 540,
                "end_deadline": 1320,
                "end_lat": 35.0,
                "end_lng": 139.0,
            },
            "activities": [act("a", 600), act("b", 670)],  # 10 minutes between them
            "substitutes": [
                {
                    "id": "s",
                    "replaces": "b",
                    "title": "s",
                    "lat": 35.0,
                    "lng": 139.0,
                    "duration": 60,
                    "min_duration": 30,
                }
            ],
            "preferences": [
                {
                    "activity_id": i,
                    "tier": "nice",
                    "substitutability": 0.5,
                    "time_rigidity": "flexible",
                }
                for i in ("a", "b")
            ],
            "travel": [{"a": a, "b": b, "minutes": m, "source": source} for a, b, m in legs],
            "event": {"type": "CLOSURE", "occurred_at": 540, "activity_id": "b"},
        }
    )


def _minutes(inp: RecoveryInput) -> dict[tuple[str, str], int]:
    return {(t.a, t.b): t.minutes for t in inp.travel}


def test_estimate_is_capped_at_the_planned_gap_and_stand_ins_save_the_same() -> None:
    inp = _day()
    out = _minutes(trust_planned_gaps(inp))
    assert out[("a", "b")] == 10
    assert out[("a", "s")] == 15
    assert out[("a", "hotel")] == 30
    assert _minutes(inp)[("a", "b")] == 20  # the input itself is untouched


def test_api_times_are_kept() -> None:
    inp = _day("api")
    assert trust_planned_gaps(inp) is inp


def test_failed_search_is_remembered() -> None:
    class Down:
        def search_with_hours(self, *args, **kwargs):
            raise PlacesError("HTTP 429")

    watched = _WatchedPlaces(Down())
    with pytest.raises(PlacesError):
        watched.search_with_hours("museum")
    assert watched.failed
