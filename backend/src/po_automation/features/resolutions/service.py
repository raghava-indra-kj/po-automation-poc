"""Apply and record reviewer actions inside the caller's transaction."""

from datetime import UTC, datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ...api.errors import ApiException
from ...infra.database.models.orders import PORequestItem
from ...infra.database.models.products import Product
from ...infra.database.models.resolutions import PoLineResolution
from ..line_checks.contracts import LineCheck
from ..line_checks.rules import BLOCKING_ISSUES
from ..line_checks.service import decimal_text, load_line_checks, normalize_code, refresh_line_checks
from .contracts import LineResolution, ResolutionBody

CENT = Decimal("0.01")


def _record(
    session: Session,
    request_id: int,
    line_number: int,
    issue: str,
    action: str,
    *,
    now: datetime,
    field: str | None = None,
    old_value: str | None = None,
    new_value: str | None = None,
    note: str | None = None,
) -> None:
    session.add(
        PoLineResolution(
            request_id=request_id,
            line_number=line_number,
            issue=issue,
            action=action,
            field=field,
            old_value=old_value,
            new_value=new_value,
            note=note,
            created_at=now,
        )
    )


def _recalculate_amount(item: PORequestItem) -> None:
    """A changed price or quantity changes the line amount; PO header totals stay as the customer sent them."""
    if item.quantity is not None and item.unit_price is not None:
        item.line_amount = (item.quantity * item.unit_price).quantize(CENT, rounding=ROUND_HALF_UP)


def apply_resolution(
    session: Session, request_id: int, line_number: int, body: ResolutionBody, *, now: datetime
) -> None:
    """Change the line as the action requires, log old and new values, then re-check the request."""
    item = session.scalar(
        select(PORequestItem)
        .where(PORequestItem.request_id == request_id, PORequestItem.line_number == line_number)
        .with_for_update()
    )
    if item is None:
        raise ApiException(404, "Not found", "Request line was not found.", "requests.line_not_found")
    check = next((check for check in load_line_checks(session, request_id) if check.line_number == line_number), None)
    if check is None or body.issue not in check.issues:
        raise ApiException(
            409,
            "Issue no longer present",
            "This line no longer has that issue. Refresh the request and try again.",
            "requests.issue_not_present",
        )

    record = {"now": now, "note": body.note}
    match body.action:
        case "USE_OUR_PRICE":
            old = decimal_text(item.unit_price)
            item.unit_price = check.expected_unit_price
            _recalculate_amount(item)
            record |= {"field": "unit_price", "old_value": old, "new_value": decimal_text(item.unit_price)}
        case "KEEP_CUSTOMER_PRICE":
            kept = decimal_text(item.unit_price)
            record |= {"field": "unit_price", "old_value": kept, "new_value": kept}
        case "MAP_PRODUCT":
            product = session.get(Product, body.product_id)
            if product is None:
                raise ApiException(404, "Not found", "Product was not found.", "products.not_found")
            old = item.product_code
            item.product_code = product.sku
            record |= {"field": "product_code", "old_value": old, "new_value": product.sku}
        case "APPLY_ROUNDED_QTY" | "ROUND_UP_TO_ONE_SHIPPER":
            old = decimal_text(item.quantity)
            item.quantity = (
                check.suggested_quantity if body.action == "APPLY_ROUNDED_QTY" else Decimal(check.shipper_size or 0)
            )
            _recalculate_amount(item)
            record |= {"field": "quantity", "old_value": old, "new_value": decimal_text(item.quantity)}
        case "KEEP_AS_ORDERED":
            kept = decimal_text(item.quantity)
            record |= {"field": "quantity", "old_value": kept, "new_value": kept}
        case "REMOVE_LINE":
            # Keep a readable trace of what was removed; the line itself is deleted.
            removed = item.description or item.product_code
            record |= {"old_value": removed[:255] if removed else None}

    _record(session, request_id, line_number, body.issue, body.action, **record)
    if body.action == "REMOVE_LINE":
        session.execute(delete(PORequestItem).where(PORequestItem.id == item.id))
    session.flush()
    refresh_line_checks(session, request_id, now=now)


def open_blocking_issues(checks: list[LineCheck]) -> int:
    return sum(1 for check in checks for issue in check.open_issues if issue in BLOCKING_ISSUES)


def log_untouched_warnings(session: Session, request_id: int, checks: list[LineCheck], *, now: datetime) -> None:
    """On acceptance, shipper warnings nobody acted on are recorded as kept as ordered."""
    quantities = {
        item.line_number: decimal_text(item.quantity)
        for item in session.scalars(select(PORequestItem).where(PORequestItem.request_id == request_id))
    }
    for check in checks:
        for issue in check.open_issues:
            if issue in BLOCKING_ISSUES:
                continue
            quantity = quantities.get(check.line_number)
            _record(
                session,
                request_id,
                check.line_number,
                issue,
                "KEEP_AS_ORDERED",
                now=now,
                field="quantity",
                old_value=quantity,
                new_value=quantity,
            )


def guard_flagged_edits(session: Session, request_id: int, items: list[dict[str, Any]]) -> None:
    """Flagged lines change only through resolution actions, so every change is recorded."""
    incoming = {item["line_number"]: item for item in items}
    current = {
        item.line_number: item
        for item in session.scalars(select(PORequestItem).where(PORequestItem.request_id == request_id))
    }
    for check in load_line_checks(session, request_id):
        if not check.issues or check.line_number not in current:
            continue
        saved = current[check.line_number]
        replacement = incoming.get(check.line_number)
        if (
            replacement is None
            or normalize_code(saved.product_code) != normalize_code(replacement.get("product_code"))
            or saved.quantity != replacement.get("quantity")
            or saved.unit_price != replacement.get("unit_price")
        ):
            raise ApiException(
                422,
                "Flagged line changed",
                f"Line {check.line_number} is flagged. Use its resolution actions to change its product code, "
                "quantity or price, or to remove it.",
                "requests.flagged_line_edit",
            )


def load_resolutions(session: Session, request_id: int) -> list[LineResolution]:
    return [
        LineResolution.model_validate(
            {
                "id": resolution.id,
                "line_number": resolution.line_number,
                "issue": resolution.issue,
                "action": resolution.action,
                "field": resolution.field,
                "old_value": resolution.old_value,
                "new_value": resolution.new_value,
                "note": resolution.note,
                "created_at": resolution.created_at.replace(tzinfo=UTC),
            },
            by_name=True,
        )
        for resolution in session.scalars(
            select(PoLineResolution)
            .where(PoLineResolution.request_id == request_id)
            .order_by(PoLineResolution.created_at, PoLineResolution.id)
        )
    ]
