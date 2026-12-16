"""HTTP API for planning deliveries against an accepted purchase order."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from fastapi import Path as APIPath

from ...api.errors import ApiException, problem_response
from ...infra.logging import get_request_id
from .contracts import DeliveryPlanInput, DeliveryPlanningDetails
from .service import DeliveryPlanService, SuggestionFailure
from .suggestion_contracts import DeliveryPlanSuggestion, SuggestionRequest

router = APIRouter(prefix="/purchase-orders", tags=["delivery-plans"])
OrderIdentifier = Annotated[int, APIPath(ge=1, le=18_446_744_073_709_551_615)]


def get_delivery_plan_service(request: Request) -> DeliveryPlanService:
    service: DeliveryPlanService | None = getattr(request.app.state, "delivery_plan_service", None)
    if service is None:
        raise ApiException(
            503, "Service unavailable", "MySQL PO storage is not configured.", "delivery_plans.unavailable"
        )
    return service


@router.get("/{order_id}/delivery-plan", response_model=DeliveryPlanningDetails)
def get_delivery_plan(
    order_id: OrderIdentifier,
    response: Response,
    service: Annotated[DeliveryPlanService, Depends(get_delivery_plan_service)],
) -> DeliveryPlanningDetails:
    response.headers["Cache-Control"] = "no-store"
    return service.get(order_id)


@router.post("/{order_id}/delivery-plan/suggestion", response_model=DeliveryPlanSuggestion)
def suggest_delivery_plan(
    order_id: OrderIdentifier,
    response: Response,
    service: Annotated[DeliveryPlanService, Depends(get_delivery_plan_service)],
    body: SuggestionRequest | None = None,
) -> DeliveryPlanSuggestion | Response:
    response.headers["Cache-Control"] = "no-store"
    try:
        return service.suggest(order_id, body.answers if body else None)
    except SuggestionFailure as exc:
        return problem_response(
            exc.status_code,
            exc.title,
            exc.detail,
            code=exc.code,
            request_id=get_request_id(),
            headers={"Cache-Control": "no-store"},
            data=exc.data,
        )


@router.put("/{order_id}/delivery-plan", response_model=DeliveryPlanningDetails)
def save_delivery_plan_draft(
    order_id: OrderIdentifier,
    body: DeliveryPlanInput,
    service: Annotated[DeliveryPlanService, Depends(get_delivery_plan_service)],
) -> DeliveryPlanningDetails:
    return service.save_draft(order_id, body)


@router.post("/{order_id}/delivery-plan/confirm", response_model=DeliveryPlanningDetails)
def confirm_delivery_plan(
    order_id: OrderIdentifier,
    body: DeliveryPlanInput,
    service: Annotated[DeliveryPlanService, Depends(get_delivery_plan_service)],
) -> DeliveryPlanningDetails:
    return service.confirm(order_id, body)
