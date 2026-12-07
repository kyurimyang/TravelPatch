"""Whether a place is outdoors and how much walking it takes, from Google's place types
(decision 2026-11-27).

Rules on Google's own labels, not a guess (invariant 8): a type that settles it gives True or
False; anything else, or labels that disagree (a cafe in a park), stays None = unknown, which
the engine reads as "keep it, tell the user to check on site". The types are read per request
with the place's details and never stored (Google terms decision 2026-11-16).

Used for the day's own pieces (plan_builder) and for stand-in places (substitute_finder), so a
museum is "inside" in both.

When the types do not settle it (a shrine, a street: "tourist_attraction" only), the user's own
title may (decision 2026-12-07, live QA: rain all day kept "메이지신궁 산책" and "다케시타도리
구경" because both were unknown). A walk, a street, a beach is outdoors by what the user wrote,
not by a guess: a fixed word list, the same title always giving the same answer. Words for both
sides, or none, still leave None.
"""

import re
import unicodedata

from app.schemas.enums import Category

INDOOR_TYPES = {
    "museum",
    "art_gallery",
    "aquarium",
    "shopping_mall",
    "department_store",
    "movie_theater",
    "library",
    "bowling_alley",
    "planetarium",
    "book_store",
    "restaurant",
    "cafe",
    "coffee_shop",
    "bar",
    "bakery",
    "spa",
}
INDOOR_SUFFIXES = ("_restaurant", "_cafe", "_bar", "_museum", "_store", "_shop")
OUTDOOR_TYPES = {
    "park",
    "garden",
    "botanical_garden",
    "zoo",
    "amusement_park",
    "beach",
    "hiking_area",
    "national_park",
    "campground",
    "plaza",
    "city_park",
    "state_park",
    "wildlife_park",
    "water_park",
    "picnic_ground",
    "marina",
    "ski_resort",
}
# Places that are mostly walking around (tiredness shortens them first).
WALKING_TYPES = OUTDOOR_TYPES | {"market", "shopping_mall", "department_store"}


# Words in the user's title that say where the piece happens. Korean ones match anywhere in the
# title (spaces ignored), English ones as whole words. "~도리" is a Japanese street (通り) and
# only counts at the end of a word, so "닭도리탕" does not.
_OUTDOOR_KO = (
    "산책",
    "거리",
    "골목",
    "해변",
    "해수욕장",
    "바닷가",
    "공원",
    "정원",
    "숲길",
    "등산",
    "하이킹",
    "트레킹",
    "둘레길",
    "산책로",
    "강변",
    "호숫가",
    "마을",
    "야시장",
)
_INDOOR_KO = (
    "박물관",
    "미술관",
    "갤러리",
    "전시",
    "쇼핑몰",
    "백화점",
    "아쿠아리움",
    "수족관",
    "영화관",
    "극장",
    "실내",
    "카페",
    "식당",
    "라멘",
    "스시",
)
_OUTDOOR_EN = re.compile(r"\b(walk|stroll|street|beach|park|garden|hike|hiking|trail)\b")
_INDOOR_EN = re.compile(r"\b(museum|gallery|mall|aquarium|cinema|theater|theatre|indoor)\b")
_DORI = re.compile(r"\S도리(?=\s|$)")


def title_outdoor(title: str) -> bool | None:
    """True / False when the title's own words say so, None when they do not (or disagree)."""
    text = unicodedata.normalize("NFC", title).casefold()
    flat = "".join(text.split())
    outside = (
        any(w in flat for w in _OUTDOOR_KO)
        or bool(_OUTDOOR_EN.search(text))
        or bool(_DORI.search(text))
    )
    inside = any(w in flat for w in _INDOOR_KO) or bool(_INDOOR_EN.search(text))
    if outside == inside:
        return None
    return outside


def place_outdoor(types: tuple[str, ...], title: str = "") -> bool | None:
    """True / False when Google's types say so, else what the title says, else None."""
    outside = any(t in OUTDOOR_TYPES for t in types)
    inside = any(t in INDOOR_TYPES or t.endswith(INDOOR_SUFFIXES) for t in types)
    if outside != inside:
        return outside
    if outside and inside:
        return None  # Google itself is mixed (a cafe in a park): the title does not overrule it
    return title_outdoor(title) if title else None


# Words in the user's title that say the piece is spent walking (2026-12-07, like the outdoor
# words): "지쳤어요" changed nothing on a day of shrine, street and stroll, all "unknown".
_WALKING_KO = (
    "산책",
    "거리",
    "골목",
    "걷",
    "도보",
    "하이킹",
    "트레킹",
    "등산",
    "둘레길",
    "투어",
    "시장",
    "마을",
    "공원",
    "정원",
    "해변",
    "해수욕장",
)
_WALKING_EN = re.compile(r"\b(walk|stroll|street|hike|hiking|trail|tour|market|park|garden)\b")


def place_walking(types: tuple[str, ...], category: Category, title: str = "") -> bool | None:
    """True for a walk-around place, False for sitting down (a meal, a cafe), else what the
    title's own words say, else None."""
    if category in (Category.MEAL, Category.CAFE):
        return False
    if any(t in WALKING_TYPES for t in types):
        return True
    text = unicodedata.normalize("NFC", title).casefold()
    flat = "".join(text.split())
    if any(w in flat for w in _WALKING_KO) or _WALKING_EN.search(text) or _DORI.search(text):
        return True
    return None
