"""Pure line check rules; no database access, so every outcome is easy to test and explain."""

from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal, localcontext

from ..products.contracts import normalize_unit
from .contracts import UnitConversion, UnitConversionProblem

CENT = Decimal("0.01")
QUANTITY_PRECISION = Decimal("0.001")
UNIT_PRICE_PRECISION = Decimal("0.0001")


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
    tax_rate: Decimal | None = None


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
    expected_tax_rate: Decimal | None = None
    tax_status: str = "NOT_CHECKED"


def line_issues(
    product_match_status: str,
    price_status: str,
    quantity_status: str,
    unit_status: str = "NOT_CHECKED",
    tax_status: str = "NOT_CHECKED",
) -> list[str]:
    """List the line discrepancies a reviewer must resolve before acceptance."""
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
    elif unit_status == "MISSING":
        issues.append("MISSING_UNIT")
    if tax_status == "MISMATCH":
        issues.append("TAX_MISMATCH")
    elif tax_status == "MISSING_PO_TAX":
        issues.append("MISSING_PO_TAX")
    return issues


def unit_status_for(order_unit: str | None, product_unit: str) -> str:
    """A matched product needs its standard unit before the other line checks can run."""
    ours = normalize_unit(product_unit)
    if not ours:
        return "NOT_CHECKED"
    ordered = normalize_unit(order_unit or "")
    if not ordered:
        # No unit on the PO is its own issue: nothing to convert, our unit is the likely answer.
        return "MISSING"
    return "MATCH" if ordered == ours else "MISMATCH"


def preview_unit_conversion(
    alternate_unit: str | None,
    standard_unit: str,
    factor: Decimal | None,
    quantity: Decimal | None,
    unit_price: Decimal | None,
    line_amount: Decimal | None,
    *,
    product_id: int,
) -> tuple[UnitConversion | None, UnitConversionProblem | None]:
    """Preview a verified rule only when the stored values preserve the quoted line amount."""
    if not alternate_unit or not normalize_unit(alternate_unit):
        return None, "MISSING_UNIT"
    if factor is None:
        return None, "MISSING_RULE"
    if quantity is None or quantity <= 0:
        return None, "MISSING_QUANTITY"

    # Multiplying two stored decimals can need 36 significant digits before quantization.
    with localcontext(prec=50):
        standard_quantity = quantity * factor
        if standard_quantity >= 10**15 or standard_quantity.quantize(QUANTITY_PRECISION) != standard_quantity:
            return None, "UNSUPPORTED_PRECISION"
        standard_price = None
        if unit_price is not None:
            source_amount = (quantity * unit_price).quantize(CENT, rounding=ROUND_HALF_UP)
            if line_amount is not None and source_amount != line_amount:
                return None, "PRICE_BASIS_UNCLEAR"
            standard_price = (unit_price / factor).quantize(UNIT_PRICE_PRECISION, rounding=ROUND_HALF_UP)
            if (
                abs(standard_price) >= 10**14
                or (standard_quantity * standard_price).quantize(CENT, rounding=ROUND_HALF_UP) != source_amount
            ):
                return None, "UNSUPPORTED_PRECISION"

    return UnitConversion.model_validate(
        {
            "product_id": product_id,
            "alternate_unit": alternate_unit,
            "standard_unit": standard_unit,
            "factor": factor,
            "source_quantity": quantity,
            "source_unit_price": unit_price,
            "quantity": standard_quantity.quantize(QUANTITY_PRECISION),
            "unit_price": standard_price,
            "requires_price_basis_confirmation": factor != 1 and unit_price is not None and line_amount is None,
        },
        by_name=True,
    ), None


def discount_for(quantity: Decimal, slabs: tuple[DiscountSlabTerms, ...]) -> Decimal:
    """The slab whose inclusive range contains the quantity; a quantity in no slab gets no discount."""
    for slab in slabs:
        if quantity >= slab.min_quantity and (slab.max_quantity is None or quantity <= slab.max_quantity):
            return slab.discount_pct
    return Decimal("0")


def expected_unit_price(list_price: Decimal, discount_pct: Decimal) -> Decimal:
    return (list_price * (Decimal("100") - discount_pct) / Decimal("100")).quantize(CENT, rounding=ROUND_HALF_UP)


def tax_status_for(tax_rate: Decimal | None, product: ProductTerms) -> str:
    """The line's own rate against the product's; a product without a rate cannot be checked."""
    if product.tax_rate is None:
        return "NOT_CHECKED"
    if tax_rate is None:
        return "MISSING_PO_TAX"
    return "MATCH" if tax_rate == product.tax_rate else "MISMATCH"


def check_line(
    product_code: str | None,
    quantity: Decimal | None,
    unit_price: Decimal | None,
    product: ProductTerms | None,
    uom: str | None = None,
    tax_rate: Decimal | None = None,
) -> LineCheckResult:
    """Product match first; price and shipper size are only checked for a supplied product with a quantity."""
    if product is None:
        status = "MISSING_CODE" if product_code is None or not product_code.strip() else "NOT_SUPPLIED"
        return LineCheckResult(None, status, None, None, None, "NOT_CHECKED", None, None, "NOT_CHECKED")

    unit_status = unit_status_for(uom, product.uom)
    # Tax does not depend on the quantity, but it waits for the unit like the other checks.
    unit_open = unit_status in ("MISMATCH", "MISSING")
    tax_status = "NOT_CHECKED" if unit_open else tax_status_for(tax_rate, product)
    if quantity is None or quantity <= 0 or unit_open:
        # Discounts and packing need a quantity expressed in the product's standard unit.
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
            product.tax_rate,
            tax_status,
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
        product.tax_rate,
        tax_status,
    )
