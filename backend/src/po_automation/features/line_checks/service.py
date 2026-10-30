"""Run the line check rules for a whole request inside the caller's transaction."""

from collections import defaultdict
from datetime import UTC, datetime

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from ...infra.database.models.line_checks import PoLineCheck
from ...infra.database.models.orders import PORequestItem
from ...infra.database.models.products import Product, ProductDiscountSlab
from .contracts import LineCheck
from .rules import DiscountSlabTerms, ProductTerms, check_line


def normalize_code(code: str | None) -> str | None:
    """Product codes match SKUs ignoring case and surrounding spaces."""
    if code is None:
        return None
    return code.strip().lower() or None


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
            product.id, product.list_price, product.shipper_size, tuple(slabs[product.id])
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
            item.product_code, item.quantity, item.unit_price, products.get(code) if code is not None else None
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
                checked_at=now,
            )
        )
    session.flush()


def load_line_checks(session: Session, request_id: int) -> list[LineCheck]:
    """Saved results in line order; the product name is read live and is null once the product is deleted."""
    rows = session.execute(
        select(PoLineCheck, PORequestItem.line_number, Product.name)
        .join(PORequestItem, PORequestItem.id == PoLineCheck.request_item_id)
        .outerjoin(Product, Product.id == PoLineCheck.product_id)
        .where(PORequestItem.request_id == request_id)
        .order_by(PORequestItem.line_number)
    ).all()
    return [
        LineCheck.model_validate(
            {
                "line_number": line_number,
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
                "checked_at": check.checked_at.replace(tzinfo=UTC),
            },
            by_name=True,
        )
        for check, line_number, product_name in rows
    ]
