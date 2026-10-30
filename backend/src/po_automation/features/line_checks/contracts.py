"""Camel-case line check results returned with each request."""

from datetime import datetime
from decimal import Decimal
from typing import Literal

from ...api.schema import ApiSchema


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
    checked_at: datetime
