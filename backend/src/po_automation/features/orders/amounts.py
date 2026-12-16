"""Line amounts and order totals, always calculated from the lines; never typed in or copied from the PO."""

from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from ...infra.database.models.orders import PORequest, PORequestItem

CENT = Decimal("0.01")
HUNDRED = Decimal("100")


def line_amount(quantity: Decimal | None, unit_price: Decimal | None) -> Decimal | None:
    """Quantity times unit price, rounded half up to paise; unknown while either is missing."""
    if quantity is None or unit_price is None:
        return None
    return (quantity * unit_price).quantize(CENT, rounding=ROUND_HALF_UP)


def line_tax(amount: Decimal | None, tax_rate: Decimal | None) -> Decimal | None:
    """Tax on one line at that line's own rate, rounded half up to paise."""
    if amount is None or tax_rate is None:
        return None
    return (amount * tax_rate / HUNDRED).quantize(CENT, rounding=ROUND_HALF_UP)


@dataclass(frozen=True, slots=True)
class OrderTotals:
    subtotal: Decimal | None
    tax_amount: Decimal | None
    grand_total: Decimal | None


def order_totals(lines: list[tuple[Decimal | None, Decimal | None]]) -> OrderTotals:
    """Totals from (line amount, tax rate) pairs; all are unknown while any line lacks an amount or a rate."""
    if not lines or any(amount is None or rate is None for amount, rate in lines):
        return OrderTotals(None, None, None)
    subtotal = sum((amount for amount, _ in lines if amount is not None), Decimal("0"))
    tax = sum((line_tax(amount, rate) or Decimal("0") for amount, rate in lines), Decimal("0"))
    return OrderTotals(subtotal, tax, subtotal + tax)


def recalculate_request(session: Session, request: PORequest) -> None:
    """Refresh every line amount and the order totals of a request from its current lines."""
    items = session.scalars(select(PORequestItem).where(PORequestItem.request_id == request.id)).all()
    for item in items:
        item.line_amount = line_amount(item.quantity, item.unit_price)
    totals = order_totals([(item.line_amount, item.tax_rate) for item in items])
    request.subtotal = totals.subtotal
    request.tax_amount = totals.tax_amount
    request.grand_total = totals.grand_total
    session.flush()
