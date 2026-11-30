from typing import Annotated

from fastapi import APIRouter, Depends

from app.routers.deps import charged_places, get_routes_client_optional
from app.routers.places_errors import places_http_error
from app.schemas.plan import BuiltPlan, PlanRequest
from app.services.add_place import AddPlaceRequest, AddPlaceResponse, add_place
from app.services.places_client import GooglePlacesClient, PlacesError
from app.services.plan_builder import build_plan
from app.services.routes_client import GoogleRoutesClient

router = APIRouter(prefix="/plans", tags=["plans"])


def _labels(req: PlanRequest) -> dict[str, str]:
    """place_id -> the user's word for it, to name a failed place in the answer."""
    labels = {req.hotel_place_id: "숙소"}
    for flight in (req.arrival, req.departure):
        if flight is not None:
            labels[flight.airport_place_id] = "공항"
    labels.update({it.place_id: it.title for it in req.items})  # a line's own name wins
    return labels


# Plain `def`: Google calls block, so FastAPI runs it in a worker thread.
@router.post("/build", response_model=BuiltPlan)
def build(
    req: PlanRequest,
    places: Annotated[GooglePlacesClient, Depends(charged_places)],
    routes: Annotated[GoogleRoutesClient | None, Depends(get_routes_client_optional)],
) -> BuiltPlan:
    """One trip day (place_ids, times, tiers) -> engine input pieces. Nothing is stored.
    Real travel minutes from Google Routes when a key is set, estimates otherwise. The Routes
    call is part of this one counted call (same daily limit as Places)."""
    try:
        return build_plan(req, places, routes)
    except PlacesError as e:
        raise places_http_error(e, _labels(req)) from e


@router.post("/add-place", response_model=AddPlaceResponse)
def add_place_to_day(
    req: AddPlaceRequest, places: Annotated[GooglePlacesClient, Depends(charged_places)]
) -> AddPlaceResponse:
    """ "꼭 가고 싶은 곳": a picked place -> the MUST_VISIT event and the day's travel table with it,
    ready for POST /recoveries. Nothing is stored."""
    try:
        return add_place(req, places)
    except PlacesError as e:
        raise places_http_error(e, {req.place_id: req.title}) from e
