"""Accepted PO context and transport contracts for a shipment proposal."""

from datetime import date
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import Field, StringConstraints, field_validator

from ...api.schema import ApiSchema
from .contracts import DeliveryAllocationInput, PackingPolicy, PlannedDeliveryInput


class ConfirmedUnitConversion(ApiSchema):
    alternate_unit: str
    factor: Decimal = Field(gt=0, max_digits=18, decimal_places=6)


class SuggestionLine(ApiSchema):
    purchase_order_item_id: int
    line_number: int
    product_code: str | None
    description: str
    quantity: Decimal
    standard_unit: str | None
    shipper_size: int | None
    packing_policy: PackingPolicy | None
    conversion: ConfirmedUnitConversion | None = None


class ReviewerAnswer(ApiSchema):
    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    answer: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class SuggestionRequest(ApiSchema):
    """The reviewer's answers to the questions an earlier attempt asked."""

    answers: list[ReviewerAnswer] = Field(default_factory=list, max_length=10)


class SuggestionContext(ApiSchema):
    po_number: str
    current_date: date
    ship_to_name: str | None
    ship_to_address: str | None
    requested_delivery_date: date | None
    delivery_instructions: str | None
    reviewer_answers: list[ReviewerAnswer] = Field(default_factory=list)
    lines: list[SuggestionLine]


class SuggestionDelivery(PlannedDeliveryInput):
    planned_delivery_date: date
    items: list[DeliveryAllocationInput] = Field(min_length=1, max_length=500)

    @field_validator("planned_delivery_date", mode="before")
    @classmethod
    def require_calendar_date(cls, value: object) -> object:
        # JSON dates must be calendar dates, even though Pydantic can also coerce numeric timestamps.
        if type(value) is date:
            return value
        if isinstance(value, str):
            parsed = date.fromisoformat(value)
            if value == parsed.isoformat():
                return parsed
        raise ValueError("Use a calendar date in YYYY-MM-DD format.")


class AIReadySuggestion(ApiSchema):
    status: Literal["ready"]
    deliveries: list[SuggestionDelivery] = Field(min_length=1, max_length=500)
    split_reason: str | None = Field(default=None, max_length=10000)


class ClarificationIssue(ApiSchema):
    """A question the planner could not settle, with answers the model suggests the reviewer may pick."""

    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    options: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]] = Field(
        default_factory=list, max_length=3
    )


class AIClarificationSuggestion(ApiSchema):
    status: Literal["needs_clarification"]
    issues: list[ClarificationIssue] = Field(min_length=1, max_length=10)


type AIPlanSuggestion = Annotated[AIReadySuggestion | AIClarificationSuggestion, Field(discriminator="status")]


class ReadySuggestion(AIReadySuggestion):
    order_id: int
    base_revision: int | None


class ClarificationSuggestion(AIClarificationSuggestion):
    order_id: int
    base_revision: int | None


type DeliveryPlanSuggestion = Annotated[ReadySuggestion | ClarificationSuggestion, Field(discriminator="status")]
