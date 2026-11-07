"""Camel-case payloads and read models for an accepted PO's delivery plan."""

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import Field, field_serializer, field_validator

from ...api.schema import ApiSchema

type PackingPolicy = Literal["FULL_SHIPPERS", "PARTIAL_ALLOWED"]
type PlanStatus = Literal["DRAFT", "CONFIRMED"]


class DeliveryAllocationInput(ApiSchema):
    purchase_order_item_id: int = Field(ge=1, strict=True)
    quantity: Decimal = Field(gt=0, max_digits=18, decimal_places=3)

    @field_serializer("quantity", when_used="json")
    def serialize_quantity(self, value: Decimal) -> str:
        return format(value.normalize(), "f")


class PlannedDeliveryInput(ApiSchema):
    planned_delivery_date: date | None = None
    notes: str | None = Field(default=None, max_length=10000)
    items: list[DeliveryAllocationInput] = Field(max_length=500)


class DeliveryPlanInput(ApiSchema):
    """A complete plan edit. Omit the revision only when creating the plan."""

    revision: int | None = Field(default=None, ge=1, le=4_294_967_295, strict=True)
    split_reason: str | None = Field(default=None, max_length=10000)
    deliveries: list[PlannedDeliveryInput]

    @field_validator("split_reason")
    @classmethod
    def trim_reason(cls, value: str | None) -> str | None:
        return (value.strip() or None) if value is not None else None


class AcceptedPlanningLine(ApiSchema):
    id: int
    line_number: int
    product_id: int
    product_image_url: str | None = None
    product_code: str | None
    description: str
    quantity: Decimal
    uom: str | None
    planning_uom: str | None
    shipper_size_snapshot: int | None
    packing_policy: PackingPolicy | None


class DeliveryAllocation(ApiSchema):
    id: int
    purchase_order_item_id: int
    quantity: Decimal


class DeliveryDetails(ApiSchema):
    id: int
    sequence_no: int
    planned_delivery_date: date | None
    notes: str | None
    items: list[DeliveryAllocation]


class DeliveryPlanDetails(ApiSchema):
    id: int
    status: PlanStatus
    revision: int
    split_reason: str | None
    confirmed_at: datetime | None
    created_at: datetime
    updated_at: datetime
    deliveries: list[DeliveryDetails]


class DeliveryPlanningDetails(ApiSchema):
    order_id: int
    po_number: str
    buyer_name: str
    ship_to_name: str | None
    ship_to_address: str | None
    requested_delivery_date: date | None
    lines: list[AcceptedPlanningLine]
    plan: DeliveryPlanDetails | None
