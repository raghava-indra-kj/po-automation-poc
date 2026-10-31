"""Pure line check rules; no database access, so every outcome is easy to test and explain."""

from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

CENT = Decimal("0.01")


@dataclass(frozen=True, slots=True)
class DiscountSlabTerms:
    min_quantity: Decimal
    max_quantity: Decimal | None  # None means "and above"
    discount_pct: Decimal


@dataclass(frozen=True, slots=True)
class ProductTerms:
    id: int
    list_price: Decimal
    shipper_size: int
    slabs: tuple[DiscountSlabTerms, ...] = ()
    uom: str = ""


@dataclass(frozen=True, slots=True)
class LineCheckResult:
    product_id: int | None
    product_match_status: str
    list_price: Decimal | None
    discount_pct: Decimal | None
    expected_unit_price: Decimal | None
    price_status: str
    shipper_size: int | None
    suggested_quantity: Decimal | None
    quantity_status: str
    unit_status: str = "NOT_CHECKED"


BLOCKING_ISSUES = frozenset({"PRICE_MISMATCH", "MISSING_PO_PRICE", "NOT_SUPPLIED", "MISSING_CODE"})


def line_issues(
    product_match_status: str, price_status: str, quantity_status: str, unit_status: str = "NOT_CHECKED"
) -> list[str]:
    """Problems a reviewer must resolve; product and price problems block acceptance, shipper and unit ones warn."""
    issues = []
    if product_match_status in ("NOT_SUPPLIED", "MISSING_CODE"):
        issues.append(product_match_status)
    if price_status == "MISMATCH":
        issues.append("PRICE_MISMATCH")
    elif price_status == "MISSING_PO_PRICE":
        issues.append("MISSING_PO_PRICE")
    if quantity_status in ("NOT_FULL_SHIPPERS", "BELOW_ONE_SHIPPER"):
        issues.append(quantity_status)
    if unit_status == "MISMATCH":
        issues.append("UNIT_MISMATCH")
    return issues


def unit_status_for(order_unit: str | None, product_unit: str) -> str:
    """Units compare ignoring case and spacing; there is no conversion, so a different unit is only flagged."""
    ordered = " ".join((order_unit or "").split()).lower()
    ours = " ".join(product_unit.split()).lower()
    if not ordered or not ours:
        return "NOT_CHECKED"
    return "MATCH" if ordered == ours else "MISMATCH"


def discount_for(quantity: Decimal, slabs: tuple[DiscountSlabTerms, ...]) -> Decimal:
    """The slab whose inclusive range contains the quantity; a quantity in no slab gets no discount."""
    for slab in slabs:
        if quantity >= slab.min_quantity and (slab.max_quantity is None or quantity <= slab.max_quantity):
            return slab.discount_pct
    return Decimal("0")


def expected_unit_price(list_price: Decimal, discount_pct: Decimal) -> Decimal:
    return (list_price * (Decimal("100") - discount_pct) / Decimal("100")).quantize(CENT, rounding=ROUND_HALF_UP)


def check_line(
    product_code: str | None,
    quantity: Decimal | None,
    unit_price: Decimal | None,
    product: ProductTerms | None,
    uom: str | None = None,
) -> LineCheckResult:
    """Product match first; price and shipper size are only checked for a supplied product with a quantity."""
    if product is None:
        status = "MISSING_CODE" if product_code is None or not product_code.strip() else "NOT_SUPPLIED"
        return LineCheckResult(None, status, None, None, None, "NOT_CHECKED", None, None, "NOT_CHECKED")

    unit_status = unit_status_for(uom, product.uom)
    if quantity is None or quantity <= 0:
        # The discount slab, and so the expected price, depends on the quantity.
        return LineCheckResult(
            product.id,
            "MATCHED",
            product.list_price,
            None,
            None,
            "NOT_CHECKED",
            product.shipper_size,
            None,
            "NOT_CHECKED",
            unit_status,
        )

    shipper_size = Decimal(product.shipper_size)
    full_shippers = quantity // shipper_size
    if quantity % shipper_size == 0:
        quantity_status, suggested_quantity = "FULL_SHIPPERS", None
    elif full_shippers >= 1:
        quantity_status, suggested_quantity = "NOT_FULL_SHIPPERS", full_shippers * shipper_size
    else:
        quantity_status, suggested_quantity = "BELOW_ONE_SHIPPER", None

    discount_pct = discount_for(quantity, product.slabs)
    expected = expected_unit_price(product.list_price, discount_pct)
    if unit_price is None:
        price_status = "MISSING_PO_PRICE"
    else:
        price_status = "MATCH" if unit_price == expected else "MISMATCH"

    return LineCheckResult(
        product.id,
        "MATCHED",
        product.list_price,
        discount_pct,
        expected,
        price_status,
        product.shipper_size,
        suggested_quantity,
        quantity_status,
        unit_status,
    )
