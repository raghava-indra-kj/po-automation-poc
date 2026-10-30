"""Camel-case resolution requests and the recorded history."""

from datetime import datetime
from typing import Literal, Self

from pydantic import Field, field_validator, model_validator

from ...api.schema import ApiSchema
from ..line_checks.contracts import Issue

Action = Literal[
    "USE_OUR_PRICE",
    "KEEP_CUSTOMER_PRICE",
    "MAP_PRODUCT",
    "REMOVE_LINE",
    "APPLY_ROUNDED_QTY",
    "ROUND_UP_TO_ONE_SHIPPER",
    "KEEP_AS_ORDERED",
]

ALLOWED_ACTIONS: dict[str, frozenset[str]] = {
    "PRICE_MISMATCH": frozenset({"USE_OUR_PRICE", "KEEP_CUSTOMER_PRICE", "REMOVE_LINE"}),
    "MISSING_PO_PRICE": frozenset({"USE_OUR_PRICE", "REMOVE_LINE"}),
    "NOT_SUPPLIED": frozenset({"MAP_PRODUCT", "REMOVE_LINE"}),
    "MISSING_CODE": frozenset({"MAP_PRODUCT", "REMOVE_LINE"}),
    "NOT_FULL_SHIPPERS": frozenset({"APPLY_ROUNDED_QTY", "KEEP_AS_ORDERED"}),
    "BELOW_ONE_SHIPPER": frozenset({"ROUND_UP_TO_ONE_SHIPPER", "KEEP_AS_ORDERED", "REMOVE_LINE"}),
}


class ResolutionBody(ApiSchema):
    """One action for one issue on one line; `productId` is required only to map a product."""

    issue: Issue
    action: Action
    note: str | None = Field(default=None, max_length=2000)
    product_id: int | None = Field(default=None, ge=1)

    @field_validator("note")
    @classmethod
    def optional_note(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None

    @model_validator(mode="after")
    def product_only_for_mapping(self) -> Self:
        if self.action not in ALLOWED_ACTIONS[self.issue]:
            raise ValueError("This action does not resolve the selected issue.")
        if (self.action == "MAP_PRODUCT") != (self.product_id is not None):
            raise ValueError("A product is required to map a product, and only then.")
        return self


class LineResolution(ApiSchema):
    id: int
    line_number: int
    issue: Issue
    action: Action
    field: Literal["unit_price", "quantity", "product_code"] | None
    old_value: str | None
    new_value: str | None
    note: str | None
    created_at: datetime
