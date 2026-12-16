"""Camel-case line check results returned with each request."""

from datetime import datetime
from decimal import Decimal
from typing import Literal

from ...api.schema import ApiSchema

Issue = Literal[
    "PRICE_MISMATCH",
    "MISSING_PO_PRICE",
    "NOT_SUPPLIED",
    "MISSING_CODE",
    "NOT_FULL_SHIPPERS",
    "BELOW_ONE_SHIPPER",
    "UNIT_MISMATCH",
    "MISSING_UNIT",
    "TAX_MISMATCH",
    "MISSING_PO_TAX",
]
UnitConversionProblem = Literal[
    "MISSING_UNIT", "MISSING_RULE", "MISSING_QUANTITY", "PRICE_BASIS_UNCLEAR", "UNSUPPORTED_PRECISION"
]


class UnitConversion(ApiSchema):
    """The exact source values and their proposed standard-unit equivalents."""

    product_id: int
    alternate_unit: str
    standard_unit: str
    factor: Decimal
    source_quantity: Decimal
    source_unit_price: Decimal | None
    quantity: Decimal
    unit_price: Decimal | None
    requires_price_basis_confirmation: bool


class LineCheck(ApiSchema):
    """Check result for one saved request line, identified by its line number."""

    line_number: int
    product_id: int | None
    product_name: str | None
    product_match_status: Literal["MATCHED", "NOT_SUPPLIED", "MISSING_CODE"]
    list_price: Decimal | None
    discount_pct: Decimal | None
    expected_unit_price: Decimal | None
    price_status: Literal["MATCH", "MISMATCH", "MISSING_PO_PRICE", "NOT_CHECKED"]
    shipper_size: int | None
    suggested_quantity: Decimal | None
    quantity_status: Literal["FULL_SHIPPERS", "NOT_FULL_SHIPPERS", "BELOW_ONE_SHIPPER", "NOT_CHECKED"]
    # The product's unit, read live like its name; the line's own unit is on the line.
    product_uom: str | None
    unit_status: Literal["MATCH", "MISMATCH", "MISSING", "NOT_CHECKED"]
    # The product's tax rate, compared with the line's own rate.
    expected_tax_rate: Decimal | None = None
    tax_status: Literal["MATCH", "MISMATCH", "MISSING_PO_TAX", "NOT_CHECKED"] = "NOT_CHECKED"
    unit_conversion: UnitConversion | None = None
    unit_conversion_problem: UnitConversionProblem | None = None
    issues: list[Issue]
    # Issues the reviewer chose to keep as sent, valid only while the kept value is still on the line.
    kept_issues: list[Issue]
    checked_at: datetime

    @property
    def open_issues(self) -> list[str]:
        return [issue for issue in self.issues if issue not in self.kept_issues]
