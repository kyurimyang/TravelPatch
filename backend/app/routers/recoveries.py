from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException

from app.engine.candidate import UnsupportedEventError
from app.llm.provider import LLMProvider
from app.routers.deps import (
    Caller,
    allow,
    get_caller,
    get_guest_quota,
    get_places_client_optional,
    get_provider_optional,
)
from app.schemas.recovery import (
    LockRequest,
    RecoveryRequest,
    RecoveryResponse,
    RestoreRequest,
    RestoreResponse,
)
from app.services.guest_quota import GuestQuota, Kind
from app.services.holds import apply_may_cut, no_stand_in
from app.services.lock import lock_in_place
from app.services.patch_search import recover_with_search
from app.services.places_client import GooglePlacesClient
from app.services.recovery_service import run_recovery, run_restore
from app.services.visited import VisitedError, apply_visited

router = APIRouter(prefix="/recoveries", tags=["recoveries"])


# Plain `def`s: the solve is CPU-bound, so FastAPI runs them in a worker thread instead of
# blocking the event loop.
@router.post("", response_model=RecoveryResponse)
def create_recovery(
    req: RecoveryRequest,
    provider: Annotated[LLMProvider | None, Depends(get_provider_optional)],
    places: Annotated[GooglePlacesClient | None, Depends(get_places_client_optional)],
    caller: Annotated[Caller, Depends(get_caller)],
    quota: Annotated[GuestQuota, Depends(get_guest_quota)],
) -> RecoveryResponse:
    try:
        inp = apply_visited(req.plan(), req.visited)  # what is left of the day (limit 8)
    except VisitedError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e

    # Steps ⑦–⑧ (services/patch_search). A guest is charged only when a search happens; past the
    # limit the engine still solves, without searched substitutes.
    def may_search() -> bool:
        return allow(caller, Kind.LLM, quota) and allow(caller, Kind.PLACES, quota)

    inp = apply_may_cut(inp, req.may_cut)
    keep = no_stand_in(inp, req.keep_place)
    try:
        _, response = recover_with_search(inp, provider, places, may_search, keep)
    except UnsupportedEventError as e:
        raise HTTPException(status_code=501, detail=str(e)) from e
    return response


@router.post("/restore", response_model=RestoreResponse)
def restore_activity(req: RestoreRequest) -> RestoreResponse:
    try:
        return run_restore(req)
    # UnsupportedEventError is a ValueError, so it has to be caught first.
    except UnsupportedEventError as e:
        raise HTTPException(status_code=501, detail=str(e)) from e
    except LookupError as e:
        raise HTTPException(status_code=404, detail=str(e)) from e
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e


@router.post("/lock", response_model=RecoveryResponse)
def lock_activities(req: LockRequest) -> RecoveryResponse:
    """Recompute with the given activities held in place. `used_input` in the answer carries the
    lock, so a later restore or lock builds on it."""
    try:
        locked = lock_in_place(req.input, req.activity_ids)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    try:
        return run_recovery(locked)
    except UnsupportedEventError as e:
        raise HTTPException(status_code=501, detail=str(e)) from e
