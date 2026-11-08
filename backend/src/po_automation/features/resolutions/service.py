"""Apply and record reviewer actions inside the caller's transaction."""

from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ...api.errors import ApiException
from ...infra.database.models.customers import Customer, CustomerAddress
from ...infra.database.models.orders import PORequest, PORequestItem
from ...infra.database.models.products import Product, ProductUnitConversion
from ...infra.database.models.resolutions import PoLineResolution
from ..customers.matching import customer_issues, find_address
from ..line_checks.contracts import UnitConversion
from ..line_checks.rules import QUANTITY_PRECISION, UNIT_PRICE_PRECISION
from ..line_checks.service import decimal_text, load_line_checks, normalize_code, refresh_line_checks
from ..products.contracts import normalize_unit
from .contracts import CustomerResolutionBody, LineResolution, ResolutionBody


def _record(
    session: Session,
    request_id: int,
    line_number: int | None,
    issue: str,
    action: str,
    *,
    now: datetime,
    field: str | None = None,
    old_value: str | None = None,
    new_value: str | None = None,
    note: str | None = None,
    unit_conversion: UnitConversion | None = None,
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
            unit_conversion=unit_conversion.model_dump(mode="json", by_alias=True) if unit_conversion else None,
            created_at=now,
        )
    )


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

    record: dict[str, Any] = {}
    match body.action:
        case "USE_OUR_PRICE":
            old = decimal_text(item.unit_price)
            item.unit_price = check.expected_unit_price
            record |= {"field": "unit_price", "old_value": old, "new_value": decimal_text(item.unit_price)}
        case "USE_OUR_UNIT":
            item.uom = check.product_uom
            record |= {"field": "uom", "old_value": None, "new_value": check.product_uom}
        case "USE_OUR_TAX_RATE":
            old = decimal_text(item.tax_rate)
            item.tax_rate = check.expected_tax_rate
            record |= {"field": "tax_rate", "old_value": old, "new_value": decimal_text(item.tax_rate)}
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
            record |= {"field": "quantity", "old_value": old, "new_value": decimal_text(item.quantity)}
        case "KEEP_AS_ORDERED":
            kept = decimal_text(item.quantity)
            record |= {"field": "quantity", "old_value": kept, "new_value": kept}
        case "CONFIRM_CONVERSION":
            conversion = check.unit_conversion
            if conversion is None or body.conversion != conversion:
                raise ApiException(
                    409,
                    "Conversion changed",
                    "Refresh the request and review the current unit conversion before confirming.",
                    "requests.conversion_changed",
                )
            if conversion.requires_price_basis_confirmation and body.price_basis_confirmed is not True:
                raise ApiException(
                    422,
                    "Price basis unconfirmed",
                    "Verify which unit the quoted price applies to before confirming.",
                    "requests.price_basis_unconfirmed",
                )
            item.uom = conversion.standard_unit
            item.quantity = conversion.quantity
            item.unit_price = conversion.unit_price
            record["unit_conversion"] = conversion
        case "CONVERT_TO_OUR_UNIT":
            record["unit_conversion"] = _convert_to_our_unit(session, item, check, body)
        case "REMOVE_LINE":
            # Keep a readable trace of what was removed; the line itself is deleted.
            removed = item.description or item.product_code
            record |= {"old_value": removed[:255] if removed else None}

    _record(session, request_id, line_number, body.issue, body.action, now=now, note=body.note, **record)
    if body.action == "REMOVE_LINE":
        session.execute(delete(PORequestItem).where(PORequestItem.id == item.id))
    session.flush()
    refresh_line_checks(session, request_id, now=now)


def _convert_to_our_unit(session: Session, item: PORequestItem, check: Any, body: ResolutionBody) -> UnitConversion:
    """Restate the line in one of the product's units, as the reviewer reads the PO. The master is not changed.

    The line amount stays as quoted, so the unit price is recalculated for the new quantity.
    """
    product = session.get(Product, check.product_id) if check.product_id is not None else None
    target_unit, target_quantity = body.target_unit or "", body.target_quantity or Decimal(0)
    if product is None:
        raise ApiException(409, "Product missing", "Map the line to a product first.", "requests.product_missing")
    if normalize_unit(target_unit) == normalize_unit(product.uom):
        factor = Decimal(1)
    else:
        factor = session.scalar(
            select(ProductUnitConversion.factor).where(
                ProductUnitConversion.product_id == product.id,
                ProductUnitConversion.unit_key == normalize_unit(target_unit),
            )
        )
        if factor is None:
            raise ApiException(
                422,
                "Unknown unit",
                f"{target_unit} is not a unit of {product.name}. Choose one of its units.",
                "requests.unknown_unit",
            )
    quantity = (target_quantity * factor).quantize(QUANTITY_PRECISION)
    if quantity <= 0:
        raise ApiException(422, "Invalid quantity", "Enter a quantity greater than zero.", "requests.invalid_quantity")
    amount = item.printed_line_amount
    if amount is None and item.quantity is not None and item.unit_price is not None:
        amount = item.quantity * item.unit_price
    unit_price = None if amount is None else (amount / quantity).quantize(UNIT_PRICE_PRECISION)
    source_quantity = item.quantity if item.quantity is not None and item.quantity > 0 else quantity
    conversion = UnitConversion.model_validate(
        {
            "product_id": product.id,
            "alternate_unit": item.uom or "",
            "standard_unit": product.uom,
            "factor": (quantity / source_quantity).quantize(UNIT_PRICE_PRECISION),
            "source_quantity": source_quantity,
            "source_unit_price": item.unit_price,
            "quantity": quantity,
            "unit_price": unit_price,
            "requires_price_basis_confirmation": False,
        },
        by_name=True,
    )
    item.uom, item.quantity, item.unit_price = product.uom, quantity, unit_price
    return conversion


def guard_flagged_edits(session: Session, request_id: int, items: list[dict[str, Any]]) -> None:
    """Flagged lines change only through resolution actions, so every change is recorded.

    A line whose only flag is its unit (different or missing) stays editable: the reviewer may correct its unit
    and quantity.
    """
    incoming = {item["line_number"]: item for item in items}
    current = {
        item.line_number: item
        for item in session.scalars(select(PORequestItem).where(PORequestItem.request_id == request_id))
    }
    for check in load_line_checks(session, request_id):
        unit_only = not [issue for issue in check.issues if issue not in ("UNIT_MISMATCH", "MISSING_UNIT")]
        if unit_only or check.line_number not in current:
            continue
        saved = current[check.line_number]
        replacement = incoming.get(check.line_number)
        if (
            replacement is None
            or normalize_code(saved.product_code) != normalize_code(replacement.get("product_code"))
            or saved.quantity != replacement.get("quantity")
            or saved.unit_price != replacement.get("unit_price")
            or saved.tax_rate != replacement.get("tax_rate")
        ):
            raise ApiException(
                422,
                "Flagged line changed",
                f"Line {check.line_number} is flagged. Use its resolution actions to change its product code, "
                "quantity, price or tax rate, or to remove it.",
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
                "unit_conversion": resolution.unit_conversion,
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


def _address_text(address: CustomerAddress) -> str:
    return (f"{address.name}: {address.address}" if address.name else address.address)[:255]


def apply_customer_resolution(
    session: Session, request: PORequest, body: CustomerResolutionBody, *, now: datetime
) -> None:
    """Link or create the request's customer or delivery address and log it as a request-level resolution."""
    if body.issue not in customer_issues(request):
        raise ApiException(
            409,
            "Issue no longer present",
            "This request no longer has that issue. Refresh the request and try again.",
            "requests.issue_not_present",
        )
    record: dict[str, Any] = {}
    match body.action:
        case "LINK_CUSTOMER":
            customer = session.get(Customer, body.customer_id)
            if customer is None:
                raise ApiException(404, "Not found", "Customer was not found.", "customers.not_found")
            request.customer_id = customer.id
            record |= {"field": "customer", "new_value": customer.name[:255]}
        case "CREATE_CUSTOMER":
            name = (request.buyer_name or "").strip()
            if not name:
                raise ApiException(
                    422,
                    "Customer name missing",
                    "Enter the customer name on the PO before creating a customer from it.",
                    "requests.customer_name_missing",
                )
            gstin = (request.buyer_gstin or "").strip().upper() or None
            email = (request.sender_email or "").strip().lower() or None
            if gstin and session.scalar(select(Customer.id).where(Customer.gstin == gstin)) is not None:
                raise ApiException(
                    409,
                    "Duplicate customer",
                    "A customer with this GSTIN already exists. Link to it instead.",
                    "customers.duplicate_gstin",
                )
            if email and session.scalar(select(Customer.id).where(Customer.contact_email == email)) is not None:
                email = None  # Another customer already uses this address; do not take it over.
            customer = Customer(name=name[:255], gstin=gstin, contact_email=email)
            session.add(customer)
            session.flush()
            request.customer_id = customer.id
            record |= {"field": "customer", "new_value": customer.name}
            ship_to = (request.ship_to_address or "").strip()
            if ship_to:
                # The PO's delivery address becomes the new customer's default, clearing both flags at once.
                address = CustomerAddress(
                    customer_id=customer.id, name=request.ship_to_name, address=ship_to, is_default=True
                )
                session.add(address)
                session.flush()
                request.ship_to_address_id = address.id
        case "LINK_ADDRESS":
            address = session.get(CustomerAddress, body.address_id)
            if address is None or address.customer_id != request.customer_id:
                raise ApiException(
                    404, "Not found", "Address was not found for this customer.", "customers.address_not_found"
                )
            request.ship_to_address_id = address.id
            record |= {"field": "ship_to_address", "new_value": _address_text(address)}
        case "ADD_ADDRESS":
            ship_to = (request.ship_to_address or "").strip()
            if not ship_to:
                raise ApiException(
                    422,
                    "Delivery address missing",
                    "The PO has no ship-to address. Add one to the customer on the Customers screen, then link it.",
                    "requests.ship_to_missing",
                )
            has_default = session.scalar(
                select(CustomerAddress.id).where(
                    CustomerAddress.customer_id == request.customer_id, CustomerAddress.is_default.is_(True)
                )
            )
            address = CustomerAddress(
                customer_id=request.customer_id,
                name=request.ship_to_name,
                address=ship_to,
                is_default=has_default is None,
            )
            session.add(address)
            session.flush()
            request.ship_to_address_id = address.id
            record |= {"field": "ship_to_address", "new_value": _address_text(address)}
    if body.action == "LINK_CUSTOMER" and request.ship_to_address_id is None and request.customer_id is not None:
        # The linked customer may already have this delivery address.
        address = find_address(session, request.customer_id, request.ship_to_address)
        if address is not None:
            request.ship_to_address_id = address.id
    _record(session, request.id, None, body.issue, body.action, now=now, note=body.note, **record)
    session.flush()
