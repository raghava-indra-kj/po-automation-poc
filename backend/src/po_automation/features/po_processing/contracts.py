"""Strict PO/NOT_PO and fixed PO extraction contracts (no business templates)."""

from datetime import date
from decimal import Decimal
from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from pydantic.alias_generators import to_camel

from ...core.currency import APP_CURRENCY


class AIData(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, validate_by_alias=True, validate_by_name=False, extra="forbid")


class Classification(AIData):
    classification: Literal["PO", "NOT_PO"]


class Party(AIData):
    name: str | None = Field(max_length=255)
    address: str | None = Field(max_length=10000)
    gstin: str | None = Field(max_length=20)

    @field_validator("name", "address", "gstin", mode="after")
    @classmethod
    def strip_text(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None


class Destination(AIData):
    name: str | None = Field(max_length=255)
    address: str | None = Field(max_length=10000)

    @field_validator("name", "address", mode="after")
    @classmethod
    def strip_text(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None


class Totals(AIData):
    """Extraction copies the printed grand total; stored and returned totals are calculated from the lines."""

    subtotal: Decimal | None = Field(max_digits=18, decimal_places=2)
    tax_amount: Decimal | None = Field(max_digits=18, decimal_places=2)
    grand_total: Decimal | None = Field(max_digits=18, decimal_places=2)


class ExtractedItem(AIData):
    line_number: int = Field(ge=1, le=2_147_483_647)
    source_line_number: str | None = Field(default=None, max_length=100)
    notes: str | None = Field(default=None, max_length=10000)
    product_code: str | None = Field(max_length=100)
    description: str | None = Field(max_length=10000)
    hsn_code: str | None = Field(max_length=20)
    quantity: Decimal | None = Field(max_digits=18, decimal_places=3)
    uom: str | None = Field(max_length=40)
    unit_price: Decimal | None = Field(max_digits=18, decimal_places=4)
    tax_rate: Decimal | None = Field(max_digits=7, decimal_places=4)
    line_amount: Decimal | None = Field(max_digits=18, decimal_places=2)

    @field_validator("source_line_number", "product_code", "description", "hsn_code", "uom", "notes", mode="after")
    @classmethod
    def strip_text(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None


class ExtractedPO(AIData):
    """Exactly the 20 header and 9 repeating line fields agreed for the POC."""

    po_number: str | None = Field(max_length=100)
    po_date: date | None
    currency: Literal["INR"] = APP_CURRENCY

    buyer: Party
    supplier: Party
    bill_to: Destination
    ship_to: Destination

    items: list[ExtractedItem] = Field(max_length=500)
    totals: Totals

    requested_delivery_date: date | None
    delivery_instructions: str | None = Field(max_length=10000)
    payment_terms: str | None = Field(max_length=10000)
    notes: str | None = Field(max_length=10000)

    @field_validator("po_number", "delivery_instructions", "payment_terms", "notes", mode="after")
    @classmethod
    def strip_text(cls, value: str | None) -> str | None:
        return value.strip() or None if value is not None else None

    @model_validator(mode="after")
    def distinct_lines(self) -> Self:
        numbers = [item.line_number for item in self.items]
        if len(numbers) != len(set(numbers)):
            raise ValueError("Line numbers must be unique")
        return self


PO_HEADER_COLUMNS: tuple[str, ...] = (
    "po_number",
    "po_date",
    "currency",
    "buyer_name",
    "buyer_address",
    "buyer_gstin",
    "supplier_name",
    "supplier_address",
    "supplier_gstin",
    "bill_to_name",
    "bill_to_address",
    "ship_to_name",
    "ship_to_address",
    "subtotal",
    "tax_amount",
    "grand_total",
    "requested_delivery_date",
    "delivery_instructions",
    "payment_terms",
    "notes",
)
PO_ITEM_COLUMNS: tuple[str, ...] = (
    "line_number",
    "source_line_number",
    "notes",
    "product_code",
    "description",
    "hsn_code",
    "quantity",
    "uom",
    "unit_price",
    "tax_rate",
    "line_amount",
)


def header_values(po: ExtractedPO) -> dict[str, object]:
    """Explicit mapping ensures the extraction schema and DB header stay aligned."""
    return {
        "po_number": po.po_number,
        "po_date": po.po_date,
        "currency": po.currency,
        "buyer_name": po.buyer.name,
        "buyer_address": po.buyer.address,
        "buyer_gstin": po.buyer.gstin,
        "supplier_name": po.supplier.name,
        "supplier_address": po.supplier.address,
        "supplier_gstin": po.supplier.gstin,
        "bill_to_name": po.bill_to.name,
        "bill_to_address": po.bill_to.address,
        "ship_to_name": po.ship_to.name,
        "ship_to_address": po.ship_to.address,
        # Replaced by the calculated totals as soon as the lines are stored.
        "subtotal": po.totals.subtotal,
        "tax_amount": po.totals.tax_amount,
        "grand_total": po.totals.grand_total,
        "requested_delivery_date": po.requested_delivery_date,
        "delivery_instructions": po.delivery_instructions,
        "payment_terms": po.payment_terms,
        "notes": po.notes,
    }


def extraction_warnings(
    po: ExtractedPO, *, printed_grand_total: Decimal | None = None, calculated_grand_total: Decimal | None = None
) -> list[dict[str, object]]:
    """Deterministic review warnings; no AI-authored diagnosis is trusted."""
    fields = {
        "poNumber": po.po_number,
        "poDate": po.po_date,
        "buyer.name": po.buyer.name,
        "supplier.name": po.supplier.name,
    }
    warnings: list[dict[str, object]] = [
        {"code": "missing_required", "field": field, "message": "Required information is missing."}
        for field, value in fields.items()
        if value is None
    ]
    if not po.items:
        warnings.append({"code": "missing_items", "field": "items", "message": "No order line items were extracted."})
    for index, item in enumerate(po.items):
        if item.description is None:
            warnings.append(
                {
                    "code": "missing_required",
                    "field": f"items[{index}].description",
                    "message": "Required information is missing.",
                }
            )
        if item.quantity is None or item.quantity <= 0:
            warnings.append(
                {
                    "code": "invalid_quantity",
                    "field": f"items[{index}].quantity",
                    "message": "A positive quantity is required.",
                }
            )
    # The calculated total counts; a different printed total is a reason to look, not a blocker.
    if (
        printed_grand_total is not None
        and calculated_grand_total is not None
        and abs(printed_grand_total - calculated_grand_total) > Decimal("0.05")
    ):
        warnings.append(
            {
                "code": "total_mismatch",
                "field": "totals.grandTotal",
                "message": (
                    f"The PO's grand total ({printed_grand_total}) differs from the calculated total "
                    f"({calculated_grand_total})."
                ),
            }
        )
    return warnings
