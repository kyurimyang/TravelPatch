"""Google Places API (New) calls: search by text, details by place_id.

This is the only place that talks to Places. Everything Google returns is display or
request-time data: only `place_id` and the coordinates may go to the cache (see
`place_cache` and migration 0002). Names, addresses and opening hours are used for the
current request and dropped. Requests ask for the fields they need (field mask), which is
also what Google recommends to keep cost down.
"""

import json
import os
import time
from pathlib import Path
from threading import Lock
from typing import Any

import httpx
from dotenv import load_dotenv
from pydantic import BaseModel, ConfigDict

# .env sits at the repo root, three levels above backend/app/services.
_ENV_PATH = Path(__file__).resolve().parents[3] / ".env"
BASE_URL = "https://places.googleapis.com/v1"
TIMEOUT_SECONDS = 10.0
MAX_CANDIDATES = 5
NEAR_RADIUS_M = 1500.0  # substitutes: about a 20-minute walk around the closed place

SEARCH_FIELDS = "places.id,places.displayName,places.formattedAddress,places.location,places.types"
# types: indoor/outdoor and walking by rule (services/place_kind.py), read per request, not stored.
DETAIL_FIELDS = "id,location,timeZone,regularOpeningHours.periods,types"
# Substitute search (decision 2026-11-27): the hours and time zone come with the hits, so no
# details call per hit. One "Text Search Enterprise" request ($35/1000) instead of a Text Search
# Pro ($32/1000) plus up to MAX_CANDIDATES "Place Details Enterprise" ($20/1000 each); and the
# daily Place Details quota is no longer spent on substitutes (live test: HTTP 429 after ~10
# searches). The plain search (users picking a place) stays on SEARCH_FIELDS.
SEARCH_WITH_HOURS_FIELDS = SEARCH_FIELDS + ",places.timeZone,places.regularOpeningHours.periods"
# A place's name for the screen (decision 2026-12-02): the trip keeps only place ids, so the day
# list asks for the names when it is shown and keeps them for that visit only (Google: store the
# id, fetch fresh details when the user looks at the place).
NAME_FIELDS = "id,displayName,shortFormattedAddress,timeZone"


# Same answer for the same request within this many minutes, from this process's memory
# (2026-12-14, before the demo): every reload, every screen and every guest asked Google again
# for the same hotel, the same day's places and the same stand-in search. Memory only and for
# minutes, like the browser's plan cache (frontend api/plans.ts): nothing is written anywhere,
# so the terms decision of 2026-11-16 holds. PLACES_MEMORY_TTL_MIN overrides it; 0 turns it off.
MEMORY_TTL_MIN = 30
MEMORY_MAX_ENTRIES = 2000


def _ttl_from_env() -> float:
    raw = os.environ.get("PLACES_MEMORY_TTL_MIN", "").strip()
    try:
        minutes = float(raw) if raw else MEMORY_TTL_MIN
    except ValueError:
        minutes = MEMORY_TTL_MIN
    return max(0.0, minutes) * 60


class PlacesError(RuntimeError):
    """Google could not answer (network, quota, bad key). The message never contains the key."""


class PlacesConfigError(PlacesError):
    """GOOGLE_PLACES_API_KEY missing."""


class _Frozen(BaseModel):
    model_config = ConfigDict(frozen=True)


class PlaceCandidate(_Frozen):
    """One search hit, for the user to pick from. Name and address are display only."""

    place_id: str
    name: str
    address: str | None
    lat: float
    lng: float
    types: tuple[str, ...] = ()  # Google place types, e.g. "japanese_izakaya_restaurant"


class OpeningPeriod(_Frozen):
    """Google's weekly period: days are 0=Sunday..6=Saturday, times are minutes since midnight.
    `close_*` None means open around the clock."""

    open_day: int
    open_minute: int
    close_day: int | None
    close_minute: int | None


class PlaceDetails(_Frozen):
    place_id: str
    lat: float
    lng: float
    time_zone: str | None
    # None = Google gave no hours: unknown, never "always open" (invariant 8).
    periods: tuple[OpeningPeriod, ...] | None
    types: tuple[str, ...] = ()  # Google place types, e.g. "park", "museum"


def _point(raw: dict[str, Any], key: str) -> tuple[int, int] | None:
    point = raw.get(key)
    if point is None:
        return None
    return int(point.get("day", 0)), int(point.get("hour", 0)) * 60 + int(point.get("minute", 0))


def _parse_periods(raw: dict[str, Any]) -> tuple[OpeningPeriod, ...] | None:
    periods = (raw.get("regularOpeningHours") or {}).get("periods")
    if not periods:
        return None
    out = []
    for p in periods:
        opened, closed = _point(p, "open"), _point(p, "close")
        if opened is None:
            continue
        out.append(
            OpeningPeriod(
                open_day=opened[0],
                open_minute=opened[1],
                close_day=closed[0] if closed else None,
                close_minute=closed[1] if closed else None,
            )
        )
    return tuple(out) or None


class GooglePlacesClient:
    def __init__(
        self,
        api_key: str | None = None,
        client: httpx.Client | None = None,
        memory_ttl_s: float | None = None,
        clock: Any = time.monotonic,
    ) -> None:
        load_dotenv(_ENV_PATH)
        key = (api_key or os.environ.get("GOOGLE_PLACES_API_KEY", "")).strip()
        if not key:
            raise PlacesConfigError("GOOGLE_PLACES_API_KEY is not set (see .env)")
        self._key = key
        self._http = client or httpx.Client(timeout=TIMEOUT_SECONDS)
        self._ttl = _ttl_from_env() if memory_ttl_s is None else memory_ttl_s
        self._clock = clock
        self._memory: dict[str, tuple[float, dict[str, Any]]] = {}
        self._lock = Lock()

    def _call(self, method: str, url: str, fields: str, **kwargs: Any) -> dict[str, Any]:
        """One Places request, or its answer from memory when the same request was answered
        within the TTL. Failures are never remembered: the next call asks Google again."""
        if self._ttl <= 0:
            return self._fetch(method, url, fields, **kwargs)
        key = json.dumps([method, url, fields, kwargs], sort_keys=True, default=str)
        now = self._clock()
        with self._lock:
            hit = self._memory.get(key)
            if hit is not None and now - hit[0] < self._ttl:
                return hit[1]
        data = self._fetch(method, url, fields, **kwargs)
        with self._lock:
            if len(self._memory) >= MEMORY_MAX_ENTRIES:
                # Drop the expired ones; if all are fresh, the oldest half.
                fresh = {k: v for k, v in self._memory.items() if now - v[0] < self._ttl}
                if len(fresh) >= MEMORY_MAX_ENTRIES:
                    by_age = sorted(fresh.items(), key=lambda kv: kv[1][0])
                    fresh = dict(by_age[len(by_age) // 2 :])
                self._memory = fresh
            self._memory[key] = (now, data)
        return data

    def _fetch(self, method: str, url: str, fields: str, **kwargs: Any) -> dict[str, Any]:
        headers = {"X-Goog-Api-Key": self._key, "X-Goog-FieldMask": fields}
        try:
            response = self._http.request(method, url, headers=headers, **kwargs)
        except httpx.HTTPError as exc:
            raise PlacesError(f"Places request failed: {type(exc).__name__}") from exc
        if response.status_code != 200:
            try:
                detail = response.json().get("error", {}).get("message", "")
            except ValueError:
                detail = ""
            raise PlacesError(f"Places returned HTTP {response.status_code}: {detail[:200]}")
        return response.json()

    def _search(
        self,
        query: str,
        language: str,
        near: tuple[float, float] | None,
        radius_m: float,
        fields: str,
    ) -> list[dict[str, Any]]:
        body: dict[str, Any] = {
            "textQuery": query,
            "languageCode": language,
            "maxResultCount": MAX_CANDIDATES,
        }
        if near is not None:
            center = {"latitude": near[0], "longitude": near[1]}
            body["locationBias"] = {"circle": {"center": center, "radius": radius_m}}
        data = self._call("POST", f"{BASE_URL}/places:searchText", fields, json=body)
        return [p for p in data.get("places", []) if "id" in p and "location" in p]

    def search(
        self,
        query: str,
        language: str = "ko",
        near: tuple[float, float] | None = None,
        radius_m: float = NEAR_RADIUS_M,
    ) -> list[PlaceCandidate]:
        """Candidates for a place name, in Google's order. The caller (the user) picks one.

        `near` (lat, lng) prefers results around that point (a bias, not a hard limit)."""
        return [_candidate(p) for p in self._search(query, language, near, radius_m, SEARCH_FIELDS)]

    def search_with_hours(
        self,
        query: str,
        language: str = "ko",
        near: tuple[float, float] | None = None,
        radius_m: float = NEAR_RADIUS_M,
    ) -> list[tuple[PlaceCandidate, PlaceDetails]]:
        """`search`, with each hit's details (hours, time zone) from the same request: for
        substitutes, where every hit's hours are needed (see SEARCH_WITH_HOURS_FIELDS)."""
        found = self._search(query, language, near, radius_m, SEARCH_WITH_HOURS_FIELDS)
        return [(_candidate(p), _details(p)) for p in found]

    def details(self, place_id: str) -> PlaceDetails:
        return _details(self._call("GET", f"{BASE_URL}/places/{place_id}", DETAIL_FIELDS))

    def name(self, place_id: str, language: str = "ko") -> tuple[str, str | None, str | None]:
        """(name, short address, IANA time zone) of a place, fresh from Google. The name and
        address are never stored; the zone may be (decision 2026-11-10, a Day keeps its zone)."""
        data = self._call(
            "GET", f"{BASE_URL}/places/{place_id}", NAME_FIELDS, params={"languageCode": language}
        )
        return (
            (data.get("displayName") or {}).get("text", ""),
            data.get("shortFormattedAddress"),
            (data.get("timeZone") or {}).get("id"),
        )


def _candidate(p: dict[str, Any]) -> PlaceCandidate:
    return PlaceCandidate(
        place_id=p["id"],
        name=(p.get("displayName") or {}).get("text", ""),
        address=p.get("formattedAddress"),
        lat=p["location"]["latitude"],
        lng=p["location"]["longitude"],
        types=tuple(p.get("types", ())),
    )


def _details(data: dict[str, Any]) -> PlaceDetails:
    return PlaceDetails(
        place_id=data["id"],
        lat=data["location"]["latitude"],
        lng=data["location"]["longitude"],
        time_zone=(data.get("timeZone") or {}).get("id"),
        periods=_parse_periods(data),
        types=tuple(data.get("types", ())),
    )
