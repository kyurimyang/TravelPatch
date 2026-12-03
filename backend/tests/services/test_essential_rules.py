"""services/essential.py: which pieces are essential, by title and category (2026-12-03)."""

import pytest

from app.schemas.enums import Category
from app.services.essential import is_essential


@pytest.mark.parametrize(
    ("title", "category"),
    [
        ("점심 - Lokál Dlouhááá", Category.MEAL),
        ("Lokál Dlouhááá", Category.MEAL),  # a meal by its category alone
        ("프라하 숙소 도착 및 짐 보관", Category.OTHER),
        ("호텔 체크아웃", Category.OTHER),
        ("짐 찾기", Category.OTHER),
        ("인천공항 출발", Category.OTHER),
        ("프라하 → 빈 기차", Category.SIGHTSEEING),
        ("브런치 카페", Category.CAFE),
        ("Hotel check-in", Category.OTHER),
        ("Lunch at Café Louvre", Category.CAFE),
        ("Train to Vienna", Category.OTHER),
        ("공항 이동", Category.TRANSPORT),
    ],
)
def test_essential(title: str, category: Category) -> None:
    assert is_essential(title, category)


@pytest.mark.parametrize(
    ("title", "category"),
    [
        ("구시가지 광장 (Old Town Square)", Category.SIGHTSEEING),
        ("프라하 천문시계", Category.SIGHTSEEING),
        ("카페 사보이", Category.CAFE),
        ("팔라디움 쇼핑", Category.SHOPPING),
        ("Trainspotting bar", Category.OTHER),  # "train" only as a whole word
    ],
)
def test_not_essential(title: str, category: Category) -> None:
    assert not is_essential(title, category)
