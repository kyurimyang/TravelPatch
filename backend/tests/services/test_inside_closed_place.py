"""A closed place's own spots are no stand-in for it (user QA 2026-12-04).

감천문화마을 closed -> "감천문화마을 전망 포인트" was offered: a spot inside the closed village,
1 km from its pin, so the 50 m same-place check let it through.
"""

import pytest

from app.services.places_client import PlaceCandidate
from app.services.substitute_finder import (
    add_substitutes,
    build_substitutes,
    inside_place,
    place_names,
)
from tests.services.test_substitute_finder import (
    TUESDAY,
    FakeLLM,
    FakePlaces,
    _closed_izakaya,
    _details,
    _hit,
    _izakaya,
)


def test_place_names_are_the_title_and_its_parts_after_a_dash():
    names = place_names("마을 관광 및 사진 촬영 — 감천문화마을")
    assert "감천문화마을" in names
    assert place_names("감천 문화마을") == ("감천문화마을",)
    assert place_names("카페") == ()  # a word, not a place


@pytest.mark.parametrize(
    ("title", "hit", "km", "inside"),
    [
        ("감천문화마을", "감천문화마을 전망 포인트", 1.0, True),
        ("마을 관광 — 감천문화마을", "감천 문화마을 작은박물관", 0.5, True),
        ("국제시장", "국제시장 먹자골목", 0.2, True),
        ("Tokyo Tower", "tokyo tower main deck", 0.1, True),
        ("감천문화마을", "감천문화마을", 0.3, True),  # the same name a little apart
        ("스타벅스", "스타벅스 역삼점", 0.5, False),  # another branch is another place
        ("감천문화마을", "흰여울문화마을", 5.0, False),
        ("감천문화마을", "감천문화마을 전망 포인트", 3.0, False),  # too far to be inside
        ("카페", "카페 어니언", 0.3, False),
    ],
)
def test_inside_place(title: str, hit: str, km: float, inside: bool):
    assert inside_place(title, hit, km) is inside


def _named(name: str, pid: str) -> PlaceCandidate:
    return _hit(name).model_copy(update={"place_id": pid})


def test_a_closed_place_loses_its_own_spots_but_keeps_other_places():
    target = _izakaya(_closed_izakaya()).model_copy(update={"title": "저녁 — 토리키조쿠"})
    hits = [
        (
            _named("토리키조쿠 2층 별관", "p1"),
            _details("p1", target.lat + 0.003, target.lng, (1020, 1380)),
        ),
        (
            _named("토리키조쿠 신주쿠점", "p2"),
            _details("p2", target.lat + 0.004, target.lng, (1020, 1380)),
        ),
        (
            _named("다른 이자카야", "p3"),
            _details("p3", target.lat + 0.005, target.lng, (1020, 1380)),
        ),
    ]
    found = build_substitutes(target, hits, TUESDAY.weekday(), closed=True)
    assert [s.title for s in found.substitutes] == ["토리키조쿠 신주쿠점", "다른 이자카야"]
    assert found.skipped == (("inside_closed_place", 1),)

    # Not closed (rain, a dropped piece): a spot of the place is still a fair stand-in.
    kept = build_substitutes(target, hits, TUESDAY.weekday())
    assert len(kept.substitutes) == 3


class NamedPlaces(FakePlaces):
    def __init__(self, details, names: dict[str, str]) -> None:
        super().__init__(details)
        self._names = names

    def search(self, query, language="ko", near=None, radius_m=1500.0):
        hits = super().search(query, language, near, radius_m)
        return [h.model_copy(update={"name": self._names[h.place_id]}) for h in hits]


def test_closure_search_leaves_out_the_closed_places_spots():
    inp = _closed_izakaya()
    target = _izakaya(inp)  # titled "이자카야 저녁"
    places = NamedPlaces(
        {
            "p1": _details("p1", target.lat + 0.003, target.lng, (1020, 1380)),
            "p2": _details("p2", target.lat + 0.004, target.lng, (1020, 1380)),
        },
        {"p1": "이자카야 저녁 별관", "p2": "다른 가게"},
    )
    out = add_substitutes(inp, FakeLLM(), places)
    assert [s.title for s in out.substitutes] == ["다른 가게"]
