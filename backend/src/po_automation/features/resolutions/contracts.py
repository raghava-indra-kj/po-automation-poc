"""Camel-case resolution requests and the recorded history."""

from datetime import datetime
from decimal import Decimal
from typing import Literal, Self

from pydantic import Field, field_validator, model_validator

from ...api.schema import ApiSchema
from ..line_checks.contracts import Issue, UnitConversion

Action = Literal[
    "USE_OUR_PRICE",
    "MAP_PRODUCT",
    "REMOVE_LINE",
    "APPLY_ROUNDED_QTY",
    "ROUND_UP_TO_ONE_SHIPPER",
    "KEEP_AS_ORDERED",
    "CONFIRM_CONVERSION",
    "USE_OUR_TAX_RATE",
    "USE_OUR_UNIT",
    "CONVERT_TO_OUR_UNIT",
]
CustomerIssue = Literal["NEW_CUSTOMER", "NEW_ADDRESS"]
CustomerAction = Literal["LINK_CUSTOMER", "CREATE_CUSTOMER", "LINK_ADDRESS", "ADD_ADDRESS"]

CUSTOMER_ACTIONS: dict[str, frozenset[str]] = {
    "NEW_CUSTOMER": frozenset({"LINK_CUSTOMER", "CREATE_CUSTOMER"}),
    "NEW_ADDRESS": frozenset({"LINK_ADDRESS", "ADD_ADDRESS"}),
}

ALLOWED_ACTIONS: dict[str, frozenset[str]] = {
    "PRICE_MISMATCH": frozenset({"USE_OUR_PRICE", "REMOVE_LINE"}),
    "MISSING_PO_PRICE": frozenset({"USE_OUR_PRICE", "REMOVE_LINE"}),
    "NOT_SUPPLIED": frozenset({"MAP_PRODUCT", "REMOVE_LINE"}),
    "MISSING_CODE": frozenset({"MAP_PRODUCT", "REMOVE_LINE"}),
    "NOT_FULL_SHIPPERS": frozenset({"APPLY_ROUNDED_QTY", "KEEP_AS_ORDERED", "REMOVE_LINE"}),
    "BELOW_ONE_SHIPPER": frozenset({"ROUND_UP_TO_ONE_SHIPPER", "KEEP_AS_ORDERED", "REMOVE_LINE"}),
    "UNIT_MISMATCH": frozenset({"CONFIRM_CONVERSION", "CONVERT_TO_OUR_UNIT", "REMOVE_LINE"}),
    "MISSING_UNIT": frozenset({"USE_OUR_UNIT", "CONVERT_TO_OUR_UNIT", "REMOVE_LINE"}),
    "TAX_MISMATCH": frozenset({"USE_OUR_TAX_RATE", "REMOVE_LINE"}),
    "MISSING_PO_TAX": frozenset({"USE_OUR_TAX_RATE", "REMOVE_LINE"}),
}


class ResolutionBody(ApiSchema):
    """One action for one issue on one line.

    `productId` is required only to map a product; `targetUnit` and `targetQuantity` only to convert the line
    into one of the product's units, as the reviewer reads the PO.
    """

    issue: Issue
    action: Action
    note: str | None = Field(default=None, max_length=2000)
    product_id: int | None = Field(default=None, ge=1)
    conversion: UnitConversion | None = None
    price_basis_confirmed: Literal[True] | None = None
    target_unit: str | None = Field(default=None, min_length=1, max_length=40)
    target_quantity: Decimal | None = Field(default=None, gt=0, max_digits=18, decimal_places=3)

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
        if (self.action == "CONFIRM_CONVERSION") != (self.conversion is not None):
            raise ValueError("Confirm conversion requires the unit conversion shown in review.")
        if self.price_basis_confirmed is not None and self.action != "CONFIRM_CONVERSION":
            raise ValueError("Confirm the price basis only with a unit conversion.")
        converting = self.action == "CONVERT_TO_OUR_UNIT"
        if converting != (self.target_unit is not None and self.target_quantity is not None):
            raise ValueError("A unit and quantity are required to convert the line, and only then.")
        return self


class ProductMatchSelection(ApiSchema):
    line_number: int = Field(ge=1, le=2_147_483_647)
    product_id: int = Field(ge=1)
    expected_product_code: str | None
    expected_description: str | None
    expected_product_sku: str = Field(min_length=1, max_length=100)
    expected_product_name: str = Field(min_length=1, max_length=255)


class ProductMatchApplyBody(ApiSchema):
    matches: list[ProductMatchSelection] = Field(min_length=1, max_length=500)

    @model_validator(mode="after")
    def distinct_lines(self) -> Self:
        numbers = [match.line_number for match in self.matches]
        if len(numbers) != len(set(numbers)):
            raise ValueError("Each line can be matched only once.")
        return self


class CustomerResolutionBody(ApiSchema):
    """One action for the request's customer or delivery address; linking needs the chosen record's id."""

    issue: CustomerIssue
    action: CustomerAction
    note: str | None = Field(default=None, max_length=2000)
    customer_id: int | None = Field(default=None, ge=1)
    address_id: int | None = Field(default=None, ge=1)

    @field_validator("note")
    @classmethod
    def optional_note(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None

    @model_validator(mode="after")
    def ids_match_the_action(self) -> Self:
        if self.action not in CUSTOMER_ACTIONS[self.issue]:
            raise ValueError("This action does not resolve the selected issue.")
        if (self.action == "LINK_CUSTOMER") != (self.customer_id is not None):
            raise ValueError("A customer is required to link a customer, and only then.")
        if (self.action == "LINK_ADDRESS") != (self.address_id is not None):
            raise ValueError("An address is required to link an address, and only then.")
        return self


class LineResolution(ApiSchema):
    """A recorded reviewer action; `line_number` is null for request-level issues such as a new customer."""

    id: int
    line_number: int | None
    issue: Issue | CustomerIssue
    action: Action | CustomerAction
    field: Literal["unit_price", "quantity", "product_code", "tax_rate", "uom", "customer", "ship_to_address"] | None
    old_value: str | None
    new_value: str | None
    note: str | None
    created_at: datetime
    unit_conversion: UnitConversion | None = Field(default=None, exclude_if=lambda value: value is None)
