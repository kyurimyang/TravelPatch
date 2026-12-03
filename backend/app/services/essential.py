"""Which pieces a day cannot do without (decision 2026-12-03).

User test, Prague: two hours of oversleeping dropped lunch and "숙소 도착 및 짐 보관", both
"좋음". The tier says how much the user wants a piece; it does not say whether the day works
without it. A meal, the hotel check-in or the luggage, a train or a flight have to happen
whatever their tier, so they are marked essential here: never dropped, still free to move, shrink
or be substituted (engine/optimizer_dp.py, checked again by engine/validator.py).

Rules, not the LLM, and nothing asked of the user (decision 2026-12-02: no extra input after
pasting the plan). The same title and category always give the same answer.
"""

import re
import unicodedata

from app.schemas.enums import Category

# Categories that are essential on their own: eating, and getting somewhere by train or plane.
ESSENTIAL_CATEGORIES: frozenset[Category] = frozenset({Category.MEAL, Category.TRANSPORT})

# Words in a title that make a piece essential whatever its category (a check-in saved as
# "other", lunch saved as "cafe"). Korean words match anywhere in the title, English ones as
# whole words, so "Tram museum" or "breakfast at Tiffany's"-like titles stay rare edge cases.
_KO_WORDS: tuple[str, ...] = (
    # meals
    "아침",
    "점심",
    "저녁",
    "식사",
    "조식",
    "중식",
    "석식",
    "브런치",
    # lodging
    "숙소",
    "체크인",
    "체크아웃",
    "짐 보관",
    "짐보관",
    "짐 맡",
    "짐 찾",
    # getting there
    "공항",
    "출국",
    "입국",
    "탑승",
    "기차",
    "열차",
    "고속버스",
    "버스터미널",
)
_EN_WORDS: tuple[str, ...] = (
    "breakfast",
    "lunch",
    "dinner",
    "brunch",
    "check-in",
    "check in",
    "checkin",
    "check-out",
    "check out",
    "checkout",
    "luggage",
    "baggage",
    "airport",
    "flight",
    "boarding",
    "train",
)
_EN = re.compile(r"\b(?:" + "|".join(re.escape(w) for w in _EN_WORDS) + r")\b")


def is_essential(title: str, category: Category) -> bool:
    if category in ESSENTIAL_CATEGORIES:
        return True
    text = unicodedata.normalize("NFC", title).casefold()
    return any(w in text for w in _KO_WORDS) or _EN.search(text) is not None
