"""Run the line check rules for a whole request inside the caller's transaction."""

from collections import defaultdict
from collections.abc import Iterable
from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from ...infra.database.models.line_checks import PoLineCheck
from ...infra.database.models.orders import PORequest, PORequestItem
from ...infra.database.models.products import Product, ProductDiscountSlab
from ...infra.database.models.resolutions import PoLineResolution
from .contracts import LineCheck
from .rules import DiscountSlabTerms, ProductTerms, check_line, line_issues

# A "keep" decision applies to one value: changing the kept field makes the issue open again.
KEEP_ACTIONS = {
    "PRICE_MISMATCH": ("KEEP_CUSTOMER_PRICE", "unit_price"),
    "NOT_FULL_SHIPPERS": ("KEEP_AS_ORDERED", "quantity"),
    "BELOW_ONE_SHIPPER": ("KEEP_AS_ORDERED", "quantity"),
    # Keeping a different unit confirms the quantity is already in our unit, so a new quantity asks again.
    "UNIT_MISMATCH": ("KEEP_AS_ORDERED", "quantity"),
}


def normalize_code(code: str | None) -> str | None:
    """Product codes match SKUs ignoring case and surrounding spaces."""
    if code is None:
        return None
    return code.strip().lower() or None


def decimal_text(value: Decimal | None) -> str | None:
    """Plain text without trailing zeros, so 24.000 and 24 are the same recorded value."""
    if value is None:
        return None
    text = format(value.normalize(), "f")
    return "0" if text in ("-0", "") else text


def _kept_issues(issues: list[str], item: PORequestItem, latest: dict[tuple[int, str], PoLineResolution]) -> list[str]:
    kept = []
    for issue in issues:
        if issue not in KEEP_ACTIONS:
            continue
        action, field = KEEP_ACTIONS[issue]
        resolution = latest.get((item.line_number, issue))
        if (
            resolution is not None
            and resolution.action == action
            and resolution.new_value == decimal_text(getattr(item, field))
        ):
            kept.append(issue)
    return kept


def _product_terms(session: Session, codes: set[str]) -> dict[str, ProductTerms]:
    if not codes:
        return {}
    products = session.scalars(select(Product).where(func.lower(Product.sku).in_(codes))).all()
    slabs: dict[int, list[DiscountSlabTerms]] = defaultdict(list)
    for slab in session.scalars(
        select(ProductDiscountSlab)
        .where(ProductDiscountSlab.product_id.in_([product.id for product in products]))
        .order_by(ProductDiscountSlab.product_id, ProductDiscountSlab.min_quantity)
    ):
        slabs[slab.product_id].append(DiscountSlabTerms(slab.min_quantity, slab.max_quantity, slab.discount_pct))
    return {
        product.sku.lower(): ProductTerms(
            product.id, product.list_price, product.shipper_size, tuple(slabs[product.id]), product.uom
        )
        for product in products
    }


def refresh_line_checks(session: Session, request_id: int, *, now: datetime) -> None:
    """Replace every check result of the request with one computed from its current lines and products."""
    items = session.scalars(select(PORequestItem).where(PORequestItem.request_id == request_id)).all()
    item_ids = [item.id for item in items]
    if item_ids:
        session.execute(delete(PoLineCheck).where(PoLineCheck.request_item_id.in_(item_ids)))
    codes = {code for item in items if (code := normalize_code(item.product_code)) is not None}
    products = _product_terms(session, codes)
    for item in items:
        code = normalize_code(item.product_code)
        result = check_line(
            item.product_code,
            item.quantity,
            item.unit_price,
            products.get(code) if code is not None else None,
            item.uom,
        )
        session.add(
            PoLineCheck(
                request_item_id=item.id,
                product_id=result.product_id,
                product_match_status=result.product_match_status,
                list_price=result.list_price,
                discount_pct=result.discount_pct,
                expected_unit_price=result.expected_unit_price,
                price_status=result.price_status,
                shipper_size=result.shipper_size,
                suggested_quantity=result.suggested_quantity,
                quantity_status=result.quantity_status,
                unit_status=result.unit_status,
                checked_at=now,
            )
        )
    session.flush()


def refresh_pending_line_checks(session: Session, skus: Iterable[str], *, now: datetime) -> int:
    """Re-check requests awaiting review that have a line for one of these SKUs, e.g. after a product is saved."""
    codes = {code for sku in skus if (code := normalize_code(sku)) is not None}
    if not codes:
        return 0
    # The checks read the product master from the database; the caller's changes must be there first.
    session.flush()
    lines = session.execute(
        select(PORequestItem.request_id, PORequestItem.product_code)
        .join(PORequest, PORequest.id == PORequestItem.request_id)
        .where(PORequest.status == "PENDING_REVIEW", PORequestItem.product_code.is_not(None))
    ).all()
    request_ids = {request_id for request_id, code in lines if normalize_code(code) in codes}
    if not request_ids:
        return 0
    requests = session.scalars(
        select(PORequest.id)
        .where(PORequest.id.in_(request_ids), PORequest.status == "PENDING_REVIEW")
        .order_by(PORequest.id)
        .with_for_update()
    ).all()
    for request_id in requests:
        refresh_line_checks(session, request_id, now=now)
    return len(requests)


def load_line_checks(session: Session, request_id: int) -> list[LineCheck]:
    """Saved results in line order; product name and unit are read live and are null once the product is deleted."""
    rows = session.execute(
        select(PoLineCheck, PORequestItem, Product.name, Product.uom)
        .join(PORequestItem, PORequestItem.id == PoLineCheck.request_item_id)
        .outerjoin(Product, Product.id == PoLineCheck.product_id)
        .where(PORequestItem.request_id == request_id)
        .order_by(PORequestItem.line_number)
    ).all()
    latest: dict[tuple[int, str], PoLineResolution] = {}
    for resolution in session.scalars(
        select(PoLineResolution).where(PoLineResolution.request_id == request_id).order_by(PoLineResolution.id)
    ):
        latest[(resolution.line_number, resolution.issue)] = resolution
    results = []
    for check, item, product_name, product_uom in rows:
        issues = line_issues(check.product_match_status, check.price_status, check.quantity_status, check.unit_status)
        kept = _kept_issues(issues, item, latest)
        results.append(_line_check(check, item, product_name, product_uom, issues, kept))
    return results


def _line_check(
    check: PoLineCheck,
    item: PORequestItem,
    product_name: str | None,
    product_uom: str | None,
    issues: list[str],
    kept: list[str],
) -> LineCheck:
    return LineCheck.model_validate(
        {
            "line_number": item.line_number,
            "product_id": check.product_id,
            "product_name": product_name,
            "product_match_status": check.product_match_status,
            "list_price": check.list_price,
            "discount_pct": check.discount_pct,
            "expected_unit_price": check.expected_unit_price,
            "price_status": check.price_status,
            "shipper_size": check.shipper_size,
            "suggested_quantity": check.suggested_quantity,
            "quantity_status": check.quantity_status,
            "product_uom": product_uom,
            "unit_status": check.unit_status,
            "issues": issues,
            "kept_issues": kept,
            "checked_at": check.checked_at.replace(tzinfo=UTC),
        },
        by_name=True,
    )
