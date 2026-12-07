from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class Place(BaseModel):
    """What we may keep of a Google place: the id, and its coordinates for a limited time.

    Names, opening hours and travel times are fetched when needed and never stored (see
    migration 0002). `lat`/`lng` None means "not cached (any more)", not "unknown place".
    """

    model_config = ConfigDict(frozen=True)

    place_id: str
    lat: float | None = None
    lng: float | None = None
    fetched_at: datetime | None = None


class PlaceOption(BaseModel):
    """A search hit as the browser sees it. No coordinates: the browser keeps a trip for longer
    than Google's 30-day limit, so lat/lng stay on the server. Name and address are for the
    picker only; the trip keeps the user's own title and the place_id."""

    model_config = ConfigDict(frozen=True)

    place_id: str
    name: str
    address: str | None
    # More than FAR_KM from the hotel: likely the wrong branch or town. None = no hotel to compare.
    far: bool | None = None


class PlaceName(BaseModel):
    """A place's name and short address for the screen, fetched when shown and never stored."""

    model_config = ConfigDict(frozen=True)

    name: str
    address: str | None = None
    # The place's IANA zone ("Europe/Prague"): the screen reads "now" at the destination with it
    # (QA 2026-12-07: a phone in Seoul called a Prague café 11 minutes late at 09:41 there).
    time_zone: str | None = None


class PlaceNamesRequest(BaseModel):
    model_config = ConfigDict(frozen=True)

    # A day's pieces and the places their patches replaced: a handful, never a whole trip.
    ids: tuple[str, ...] = Field(min_length=1, max_length=20)


class PlaceNamesResponse(BaseModel):
    model_config = ConfigDict(frozen=True)

    # By place id. An id Google could not answer for is left out: the screen keeps its fallback.
    names: dict[str, PlaceName]


class PlaceSearchResponse(BaseModel):
    model_config = ConfigDict(frozen=True)

    # Google's order. Confirm takes the first one and lets the user change it (decision 2026-11-18).
    candidates: tuple[PlaceOption, ...]
