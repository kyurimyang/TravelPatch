"""Google Places API (New) calls: search by text, details by place_id.

This is the only place that talks to Places. Everything Google returns is display or
request-time data: only `place_id` and the coordinates may go to the cache (see
`place_cache` and migration 0002). Names, addresses and opening hours are used for the
current request and dropped. Requests ask for the fields they need (field mask), which is
also what Google recommends to keep cost down.
"""

import os
import time
from pathlib import Path
from typing import Any, Literal

import httpx
from dotenv import load_dotenv
from pydantic import BaseModel, ConfigDict

# .env sits at the repo root, three levels above backend/app/services.
_ENV_PATH = Path(__file__).resolve().parents[3] / ".env"
BASE_URL = "https://places.googleapis.com/v1"
TIMEOUT_SECONDS = 10.0
MAX_CANDIDATES = 5
# One more try for answers that often pass on their own: a burst over the per-minute quota, a
# Google hiccup, a dropped connection. A used-up daily quota fails again, which is cheap to learn.
RETRY_DELAY_SECONDS = 0.7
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


# Why Google could not answer, so the screen can say something true instead of one sentence:
#   quota        HTTP 429: the (daily or per-minute) quota is used up
#   auth         HTTP 401/403: the key is wrong, restricted, or the API / billing is off
#   not_found    HTTP 404 (or 400 about the place id): the stored place id is no longer valid
#   unavailable  HTTP 5xx, network failure, timeout: Google or the connection, try again
#   other        anything else
PlacesErrorKind = Literal["quota", "auth", "not_found", "unavailable", "other"]
RETRYABLE: frozenset[str] = frozenset({"quota", "unavailable"})


def _kind_for_status(status: int, detail: str) -> PlacesErrorKind:
    if status == 429:
        return "quota"
    if status in (401, 403):
        return "auth"
    if status == 404 or (status == 400 and "place" in detail.lower()):
        return "not_found"
    if status >= 500:
        return "unavailable"
    return "other"


class PlacesError(RuntimeError):
    """Google could not answer (network, quota, bad key). The message never contains the key."""

    def __init__(self, message: str, kind: PlacesErrorKind = "other") -> None:
        super().__init__(message)
        self.kind: PlacesErrorKind = kind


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
    def __init__(self, api_key: str | None = None, client: httpx.Client | None = None) -> None:
        load_dotenv(_ENV_PATH)
        key = (api_key or os.environ.get("GOOGLE_PLACES_API_KEY", "")).strip()
        if not key:
            raise PlacesConfigError("GOOGLE_PLACES_API_KEY is not set (see .env)")
        self._key = key
        self._http = client or httpx.Client(timeout=TIMEOUT_SECONDS)

    def _call(self, method: str, url: str, fields: str, **kwargs: Any) -> dict[str, Any]:
        try:
            return self._call_once(method, url, fields, **kwargs)
        except PlacesError as first:
            if first.kind not in RETRYABLE:
                raise
        time.sleep(RETRY_DELAY_SECONDS)
        return self._call_once(method, url, fields, **kwargs)

    def _call_once(self, method: str, url: str, fields: str, **kwargs: Any) -> dict[str, Any]:
        headers = {"X-Goog-Api-Key": self._key, "X-Goog-FieldMask": fields}
        try:
            response = self._http.request(method, url, headers=headers, **kwargs)
        except httpx.HTTPError as exc:
            raise PlacesError(
                f"Places request failed: {type(exc).__name__}", kind="unavailable"
            ) from exc
        if response.status_code != 200:
            try:
                detail = response.json().get("error", {}).get("message", "")
            except ValueError:
                detail = ""
            raise PlacesError(
                f"Places returned HTTP {response.status_code}: {detail[:200]}",
                kind=_kind_for_status(response.status_code, detail),
            )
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
