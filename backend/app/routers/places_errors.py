"""Google's failure -> the HTTP answer the screen can act on.

Always 502 (the server is fine, its upstream is not), with a `detail` object the browser reads:
  code     PLACES_QUOTA | PLACES_AUTH | PLACES_NOT_FOUND | PLACES_UNAVAILABLE | PLACES_ERROR
  message  Google's own words, for the log and the network tab (never holds the key)
  places   the user's own names of the places that failed, when known
"""

from fastapi import HTTPException

from app.services.places_client import PlacesError

_CODES = {
    "quota": "PLACES_QUOTA",
    "auth": "PLACES_AUTH",
    "not_found": "PLACES_NOT_FOUND",
    "unavailable": "PLACES_UNAVAILABLE",
    "other": "PLACES_ERROR",
}


def places_http_error(e: PlacesError, labels: dict[str, str] | None = None) -> HTTPException:
    """`labels` maps place_id -> what the user calls it ("숙소", the line's title)."""
    # A lookup of one place has no id list: the one label given is that place.
    ids = getattr(e, "place_ids", tuple(labels) if labels and len(labels) == 1 else ())
    names = [labels[i] for i in ids if labels and i in labels]
    detail: dict[str, object] = {"code": _CODES[e.kind], "message": str(e), "places": names}
    return HTTPException(status_code=502, detail=detail)
