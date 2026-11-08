"""Matching HTML and plain-text customer emails; internal reviewer notes are never included."""

from dataclasses import dataclass
from decimal import Decimal
from html import escape

from ...infra.database.models.orders import PORequest, PORequestItem
from ..line_checks.contracts import LineCheck
from ..line_checks.service import decimal_text
from ..resolutions.contracts import LineResolution

SIGNATURE = "Regards,\nHenkel Order Desk"


@dataclass(frozen=True, slots=True)
class EmailContent:
    subject: str
    body: str
    html_body: str


def _content(
    request: PORequest,
    fallback: str,
    title: str,
    status: str,
    body: str,
    *,
    headings: tuple[str, ...] = (),
    rows: list[tuple[str, ...]] | None = None,
) -> EmailContent:
    """Render escaped business values in an email-safe, inline-styled layout."""
    customer = (request.buyer_name or "").strip()
    greeting = f"Hello {customer} team," if customer else "Hello,"
    metadata = f"PO number: {request.po_number or 'Not available'}\nOur reference: {request.reference}"
    # Use one source for the body copy in both MIME alternatives.
    body = body.replace("Hello,", greeting, 1)
    body = body.replace(f"Our reference: {request.reference}", metadata)
    paragraphs = []
    for paragraph in body.split("\n\n"):
        if paragraph.startswith("- ") and rows:
            paragraphs.append("__DETAIL_TABLE__")
            continue  # The HTML table carries the same details as the text list.
        if paragraph.startswith("PO number:") or paragraph.startswith("Our reference:"):
            continue  # These identifiers are displayed in the summary above.
        text = escape(paragraph).replace("\n", "<br>")
        if paragraph == greeting and customer:
            text = f"Hello <strong>{escape(customer)}</strong> team,"
        if request.po_number:
            text = text.replace(escape(request.po_number), f"<strong>{escape(request.po_number)}</strong>")
        for heading in ("What happens next?", "What can you do next?", "We made the following changes during review:"):
            text = text.replace(heading, f"<strong>{heading}</strong>")
        if paragraph.startswith("Reason:"):
            text = f"<strong>{text}</strong>"
        for action in (
            "No action is required from you at this stage.",
            "reply to this email with an updated PO",
            "Reply to this email with a corrected PO",
        ):
            text = text.replace(action, f"<strong>{action}</strong>")
        text = text.replace("Henkel Order Desk", "<strong>Henkel Order Desk</strong>")
        paragraphs.append(f'<p style="margin:0 0 16px">{text}</p>')
    table = ""
    if rows:
        header = "".join(
            f'<th scope="col" style="text-align:left;padding:10px;border-bottom:1px solid #dce2e9;'
            f'background:#f4f6f9">{escape(label)}</th>'
            for label in headings
        )
        cells = "".join(
            "<tr>"
            + "".join(
                f'<td style="padding:10px;vertical-align:top;border-bottom:1px solid #e2e7ed">'
                f"{'<strong>' if index in (0, len(row) - 1) else ''}{escape(value)}"
                f"{'</strong>' if index in (0, len(row) - 1) else ''}</td>"
                for index, value in enumerate(row)
            )
            + "</tr>"
            for row in rows
        )
        table = (
            '<table style="width:100%;border-collapse:collapse;font-size:13px;margin:16px 0" >'
            f"<thead><tr>{header}</tr></thead><tbody>{cells}</tbody></table>"
        )
    # Tables belong after the introduction and before the next-step instructions.
    paragraphs = [table if paragraph == "__DETAIL_TABLE__" else paragraph for paragraph in paragraphs]
    palette = {
        "Received · Awaiting review": ("#eaf2ff", "#1557b0"),
        "Under review": ("#fff3dc", "#805000"),
        "Accepted": ("#e8f5ec", "#216b3c"),
        "Not accepted": ("#fcebed", "#a3293e"),
    }
    fill, ink = palette[status]
    summary = (
        '<table role="presentation" style="width:100%;background:#f4f6f9;margin:16px 0;'
        'border-collapse:collapse"><tr><td style="padding:10px 14px;color:#526174">PO number</td>'
        f'<td style="padding:10px 14px"><strong>{escape(request.po_number or "Not available")}</strong></td></tr>'
        '<tr><td style="padding:10px 14px;color:#526174">Our reference</td>'
        f'<td style="padding:10px 14px;overflow-wrap:anywhere"><strong>{escape(request.reference)}</strong></td>'
        "</tr></table>"
    )
    paragraphs.insert(2, summary)
    html = (
        '<!doctype html><html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1"></head>'
        '<body style="margin:0;padding:16px;background:#f4f6f9;color:#202c3a;font-family:Arial,sans-serif;'
        'font-size:14px;line-height:1.6">'
        '<table role="presentation" style="width:100%;max-width:640px;margin:auto;border-collapse:collapse;'
        'background:#ffffff"><tr><td style="padding:24px">'
        '<p style="margin:0 0 20px;font-weight:600;color:#1557b0">Henkel Order Desk</p>'
        f'<span style="display:inline-block;background:{fill};color:{ink};padding:3px 8px;'
        f'border-radius:4px;font-size:12px;font-weight:600">{escape(status)}</span>'
        f'<h1 style="font-size:23px;line-height:1.3;margin:12px 0 20px">{escape(title)}</h1>'
        + "".join(paragraphs)
        + "</td></tr></table></body></html>"
    )
    return EmailContent(_subject(request, fallback), body, html)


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
        "Thank you. We have received your purchase order for review.\n\n"
        "What happens next?\nOur team will check the products, prices, quantities, and units. "
        "We will email you when the review is complete.\n\n"
        "No action is required from you at this stage. "
        "This email confirms receipt only. Your order has not yet been accepted.\n\n"
        f"Our reference: {request.reference}\n\n"
        f"{SIGNATURE}\n"
    )
    return _content(
        request,
        f"Purchase order received ({request.reference})",
        "Purchase order received",
        "Received · Awaiting review",
        body,
    )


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
            return f"{line}: ordered in {item.uom if item else None}, but we sell this product per {check.product_uom}."
        case "MISSING_UNIT":
            return f"{line}: no unit was given; our unit is {check.product_uom}."
        case "TAX_MISMATCH" | "MISSING_PO_TAX":
            rate = decimal_text(item.tax_rate) if item else None
            return (
                f"{line}: tax rate {rate or 'not provided'}; our tax rate is {decimal_text(check.expected_tax_rate)}%."
            )
        case _:
            return f"{line}: {quantity} is less than one pack of {check.shipper_size}."


def _product_label(item: PORequestItem | None, line_number: int | None) -> str:
    if item is None:
        return f"Line {line_number}"
    return f"Line {line_number} · {item.description or item.product_code or 'Product'}" + (
        f" ({item.product_code})" if item.description and item.product_code else ""
    )


def _issue_row(check: LineCheck, item: PORequestItem | None, issue: str) -> tuple[str, str, str]:
    product = _product_label(item, check.line_number)
    quantity = decimal_text(item.quantity) if item else None
    unit = (item.uom or "unit not provided") if item else "unit not provided"
    match issue:
        case "PRICE_MISMATCH" | "MISSING_PO_PRICE":
            return (
                product,
                f"Unit price: {_money(item.unit_price if item else None)}",
                (f"Unit price: {_money(check.expected_unit_price)} per {check.product_uom or 'unit'}"),
            )
        case "NOT_FULL_SHIPPERS" | "BELOW_ONE_SHIPPER":
            return (
                product,
                f"Quantity: {quantity or 'Not provided'} {unit}",
                (f"{check.shipper_size} per pack; suggested quantity: {decimal_text(check.suggested_quantity)}"),
            )
        case "UNIT_MISMATCH":
            return product, f"Unit: {unit}", f"Standard unit: {check.product_uom or 'Not available'}"
        case "MISSING_UNIT":
            return product, "Unit not provided", f"Standard unit: {check.product_uom or 'Not available'}"
        case "TAX_MISMATCH" | "MISSING_PO_TAX":
            rate = decimal_text(item.tax_rate) if item else None
            return (
                product,
                f"Tax rate: {rate + '%' if rate is not None else 'Not provided'}",
                (f"Tax rate: {decimal_text(check.expected_tax_rate)}%"),
            )
        case "MISSING_CODE":
            return product, "Product code not provided", "Product identification required"
        case _:
            return product, "Product not matched", "Product not in our catalogue"


def _change_row(value: LineResolution, item: PORequestItem | None) -> tuple[str, str, str]:
    product = _product_label(item, value.line_number)
    old, new = value.old_value or "Not provided", value.new_value or "—"
    match value.action:
        case "USE_OUR_PRICE":
            return f"{product} · Unit price", _money(value.old_value), _money(value.new_value)
        case "APPLY_ROUNDED_QTY" | "ROUND_UP_TO_ONE_SHIPPER":
            return f"{product} · Quantity", old, new
        case "MAP_PRODUCT":
            return f"{product} · Product code", old, new
        case "USE_OUR_TAX_RATE":
            return f"{product} · Tax rate", f"{old}%", f"{new}%"
        case "USE_OUR_UNIT":
            return f"{product} · Unit", old, new
        case "CONFIRM_CONVERSION" | "CONVERT_TO_OUR_UNIT" if value.unit_conversion is not None:
            conversion = value.unit_conversion
            original = f"{decimal_text(conversion.source_quantity)} {conversion.alternate_unit}"
            converted = f"{decimal_text(conversion.quantity)} {conversion.standard_unit}"
            if conversion.source_unit_price is not None:
                original += f" at {_money(conversion.source_unit_price)} per {conversion.alternate_unit}"
            if conversion.unit_price is not None:
                converted += f" at {_money(conversion.unit_price)} per {conversion.standard_unit}"
            return f"{product} · Unit conversion", original, converted
        case _:
            return product, old, "Removed from the order"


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
        + "\n\nWhat happens next?\nOur team is reviewing these differences and will email you the final decision. "
        "If you would like to correct any details, reply to this email with an updated PO. "
        "No changes have been confirmed by this email.\n\n"
        f"Our reference: {request.reference}\n\n"
        f"{SIGNATURE}\n"
    )
    return _content(
        request,
        f"Points to check on your purchase order ({request.reference})",
        "Your purchase order needs review",
        "Under review",
        body,
        headings=("Product", "On your PO", "Our standard"),
        rows=[
            _issue_row(check, by_line.get(check.line_number), issue) for check in checks for issue in check.open_issues
        ],
    )


def _change(resolution: LineResolution) -> str | None:
    line = f"Line {resolution.line_number}"
    match resolution.action:
        case "USE_OUR_PRICE":
            return f"{line}: unit price changed from {_money(resolution.old_value)} to {_money(resolution.new_value)}."
        case "MAP_PRODUCT":
            return f"{line}: product code changed from {resolution.old_value or '—'} to {resolution.new_value}."
        case "APPLY_ROUNDED_QTY" | "ROUND_UP_TO_ONE_SHIPPER":
            return f"{line}: quantity changed from {resolution.old_value} to {resolution.new_value}."
        case "USE_OUR_TAX_RATE":
            return f"{line}: tax rate changed from {resolution.old_value or 'not provided'} to {resolution.new_value}%."
        case "USE_OUR_UNIT":
            return f"{line}: unit set to {resolution.new_value}, as no unit was given."
        case "CONFIRM_CONVERSION" | "CONVERT_TO_OUR_UNIT" if resolution.unit_conversion is not None:
            conversion = resolution.unit_conversion
            return (
                f"{line}: converted from {decimal_text(conversion.source_quantity)} {conversion.alternate_unit} "
                f"at {_money(conversion.source_unit_price)} per {conversion.alternate_unit} to "
                f"{decimal_text(conversion.quantity)} {conversion.standard_unit} "
                f"at {_money(conversion.unit_price)} per {conversion.standard_unit}."
            )
        case "REMOVE_LINE":
            removed = f" ({resolution.old_value})" if resolution.old_value else ""
            return f"{line}{removed}: removed from the order."
        case _:
            return None  # Kept as sent: nothing changed for the customer.


def accepted(
    request: PORequest,
    resolutions: list[LineResolution],
    items: list[PORequestItem] | None = None,
) -> EmailContent:
    changes = [f"- {text}" for resolution in resolutions if (text := _change(resolution))]
    summary = (
        "We made the following changes during review:\n\n" + "\n".join(changes) + "\n\n"
        if changes
        else "Your order was accepted as submitted.\n\n"
    )
    body = (
        "Hello,\n\n"
        f"Your {_po(request)} has been accepted.\n"
        f"{summary}"
        "What happens next?\nYour order is ready for delivery planning. "
        "For any questions about the accepted details, reply to this email and quote the PO number.\n\n"
        "Order acceptance does not confirm a delivery date.\n\n"
        f"Our reference: {request.reference}\n\n"
        f"{SIGNATURE}\n"
    )
    by_line = {item.line_number: item for item in (items or [])}
    return _content(
        request,
        f"Purchase order accepted ({request.reference})",
        "Your purchase order has been accepted",
        "Accepted",
        body,
        headings=("Product / change", "Original", "Accepted"),
        rows=[_change_row(value, by_line.get(value.line_number)) for value in resolutions if _change(value)],
    )


def rejected(request: PORequest) -> EmailContent:
    body = (
        "Hello,\n\n"
        f"We are unable to accept your {_po(request)}.\n\n"
        f"Reason: {request.rejection_reason}\n\n"
        "What can you do next?\nReply to this email with a corrected PO, "
        "or contact our team to discuss an alternative product.\n\n"
        f"Our reference: {request.reference}\n\n"
        f"{SIGNATURE}\n"
    )
    return _content(
        request,
        f"Purchase order not accepted ({request.reference})",
        "We could not accept your purchase order",
        "Not accepted",
        body,
    )
