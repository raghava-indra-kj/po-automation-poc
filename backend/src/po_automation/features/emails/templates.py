"""Plain-text customer emails. Reviewer notes are internal and never included."""

from dataclasses import dataclass
from decimal import Decimal

from ...infra.database.models.orders import PORequest, PORequestItem
from ..line_checks.contracts import LineCheck
from ..line_checks.service import decimal_text
from ..resolutions.contracts import LineResolution

SIGNATURE = "Regards,\nOrder Desk"


@dataclass(frozen=True, slots=True)
class EmailContent:
    subject: str
    body: str


def _subject(request: PORequest, fallback: str) -> str:
    """Reply to the customer's own subject so the message stays in their thread."""
    original = (request.email_subject or "").strip()
    if not original:
        return fallback[:500]
    return (original if original.lower().startswith("re:") else f"Re: {original}")[:500]


def _po(request: PORequest) -> str:
    return f"purchase order {request.po_number}" if request.po_number else "purchase order"


def _money(value: Decimal | str | None) -> str:
    if value is None:
        return "—"
    return f"₹{Decimal(value).quantize(Decimal('0.01')):,}"


def _line(item: PORequestItem | None, line_number: int) -> str:
    code = item.product_code if item is not None else None
    return f"Line {line_number} ({code})" if code else f"Line {line_number}"


def received(request: PORequest) -> EmailContent:
    body = (
        "Hello,\n\n"
        "Thank you. We have received your purchase order and our team will review it.\n"
        f"Our reference: {request.reference}\n\n"
        f"{SIGNATURE}\n"
    )
    return EmailContent(_subject(request, f"Purchase order received ({request.reference})"), body)


def _discrepancy_line(check: LineCheck, item: PORequestItem | None, issue: str) -> str:
    line = _line(item, check.line_number)
    quantity = decimal_text(item.quantity) if item is not None else None
    match issue:
        case "NOT_SUPPLIED":
            return f"{line}: this product is not in our catalogue."
        case "MISSING_CODE":
            return f"{line}: no product code was given, so we could not identify the product."
        case "PRICE_MISMATCH":
            price = item.unit_price if item is not None else None
            return f"{line}: the price {_money(price)} differs from our price {_money(check.expected_unit_price)}."
        case "MISSING_PO_PRICE":
            return f"{line}: no unit price was given; our price is {_money(check.expected_unit_price)}."
        case "NOT_FULL_SHIPPERS":
            return (
                f"{line}: {quantity} is not a whole number of shippers of {check.shipper_size}; "
                f"the nearest full quantity is {decimal_text(check.suggested_quantity)}."
            )
        case "UNIT_MISMATCH":
            unit = item.uom if item is not None else None
            if not unit:
                return f"{line}: no unit was given; our unit is {check.product_uom}."
            return f"{line}: ordered in {unit}, but we sell this product per {check.product_uom}."
        case _:
            return f"{line}: {quantity} is less than one shipper of {check.shipper_size}."


def discrepancy(request: PORequest, checks: list[LineCheck], items: list[PORequestItem]) -> EmailContent | None:
    """Points that need attention, or None when every line matched."""
    by_line = {item.line_number: item for item in items}
    points = [
        f"- {_discrepancy_line(check, by_line.get(check.line_number), issue)}"
        for check in checks
        for issue in check.open_issues
    ]
    if not points:
        return None
    body = (
        "Hello,\n\n"
        f"While checking your {_po(request)} we found the following points:\n\n"
        + "\n".join(points)
        + "\n\nOur team is reviewing them and will confirm the final order. "
        "If you would like to send a corrected order, please reply to this email.\n"
        f"Our reference: {request.reference}\n\n"
        f"{SIGNATURE}\n"
    )
    return EmailContent(_subject(request, f"Points to check on your purchase order ({request.reference})"), body)


def _change(resolution: LineResolution) -> str | None:
    line = f"Line {resolution.line_number}"
    match resolution.action:
        case "USE_OUR_PRICE":
            return f"{line}: unit price changed from {_money(resolution.old_value)} to {_money(resolution.new_value)}."
        case "MAP_PRODUCT":
            return f"{line}: product code changed from {resolution.old_value or '—'} to {resolution.new_value}."
        case "APPLY_ROUNDED_QTY" | "ROUND_UP_TO_ONE_SHIPPER":
            return f"{line}: quantity changed from {resolution.old_value} to {resolution.new_value}."
        case "REMOVE_LINE":
            removed = f" ({resolution.old_value})" if resolution.old_value else ""
            return f"{line}{removed}: removed from the order."
        case _:
            return None  # Kept as sent: nothing changed for the customer.


def accepted(request: PORequest, resolutions: list[LineResolution]) -> EmailContent:
    changes = [f"- {text}" for resolution in resolutions if (text := _change(resolution))]
    summary = (
        "We made the following changes during review:\n\n" + "\n".join(changes) + "\n\n"
        if changes
        else "It was accepted as sent.\n\n"
    )
    body = (
        "Hello,\n\n"
        f"Your {_po(request)} has been accepted.\n"
        f"{summary}"
        f"Our reference: {request.reference}\n\n"
        f"{SIGNATURE}\n"
    )
    return EmailContent(_subject(request, f"Purchase order accepted ({request.reference})"), body)


def rejected(request: PORequest) -> EmailContent:
    body = (
        "Hello,\n\n"
        f"We are unable to accept your {_po(request)}.\n"
        f"Reason: {request.rejection_reason}\n\n"
        "Please reply to this email if you would like to send a corrected order.\n"
        f"Our reference: {request.reference}\n\n"
        f"{SIGNATURE}\n"
    )
    return EmailContent(_subject(request, f"Purchase order not accepted ({request.reference})"), body)
