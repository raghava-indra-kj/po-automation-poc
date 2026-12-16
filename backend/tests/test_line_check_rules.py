"""Pure line check rules: product match, shipper size, discount slab and exact price."""

from decimal import Decimal

import pytest

from po_automation.features.line_checks.rules import (
    DiscountSlabTerms,
    ProductTerms,
    check_line,
    discount_for,
    expected_unit_price,
)

D = Decimal
SLABS = (
    DiscountSlabTerms(D("1"), D("47"), D("0")),
    DiscountSlabTerms(D("48"), D("95"), D("5")),
    DiscountSlabTerms(D("96"), None, D("10")),
)
CATALOG_ITEM = ProductTerms(id=7, list_price=D("850"), shipper_size=24, slabs=SLABS)


@pytest.mark.parametrize(
    ("quantity", "discount"),
    [("1", "0"), ("47", "0"), ("47.5", "0"), ("48", "5"), ("95", "5"), ("96", "10"), ("10000", "10")],
)
def test_discount_uses_inclusive_slab_ranges(quantity: str, discount: str) -> None:
    assert discount_for(D(quantity), SLABS) == D(discount)


def test_quantity_outside_every_slab_gets_no_discount() -> None:
    gapped = (DiscountSlabTerms(D("48"), D("95"), D("5")),)
    assert discount_for(D("10"), gapped) == 0
    assert discount_for(D("200"), gapped) == 0
    assert discount_for(D("10"), ()) == 0


def test_expected_price_rounds_to_two_decimals() -> None:
    assert expected_unit_price(D("850"), D("5")) == D("807.50")
    assert expected_unit_price(D("99.99"), D("12.5")) == D("87.49")  # 87.49125
    assert expected_unit_price(D("0.05"), D("10")) == D("0.05")  # 0.045 rounds half up


def test_missing_and_unknown_codes_skip_the_other_checks() -> None:
    for code in (None, "", "   "):
        result = check_line(code, D("24"), D("850"), None)
        assert result.product_match_status == "MISSING_CODE"
        assert result.price_status == "NOT_CHECKED"
        assert result.quantity_status == "NOT_CHECKED"
        assert result.product_id is None

    result = check_line("UNKNOWN-1", D("24"), D("850"), None)
    assert result.product_match_status == "NOT_SUPPLIED"
    assert (result.price_status, result.quantity_status) == ("NOT_CHECKED", "NOT_CHECKED")


def test_full_shippers_and_exact_price_match() -> None:
    result = check_line("DEMO-L243-050", D("48"), D("807.5000"), CATALOG_ITEM)
    assert result.product_id == 7
    assert result.product_match_status == "MATCHED"
    assert result.list_price == D("850")
    assert result.discount_pct == D("5")
    assert result.expected_unit_price == D("807.50")
    assert result.price_status == "MATCH"
    assert result.shipper_size == 24
    assert result.quantity_status == "FULL_SHIPPERS"
    assert result.suggested_quantity is None


def test_not_full_shippers_suggests_rounding_down() -> None:
    result = check_line("DEMO-L243-050", D("36"), D("850"), CATALOG_ITEM)
    assert result.quantity_status == "NOT_FULL_SHIPPERS"
    assert result.suggested_quantity == D("24")
    # The discount follows the quantity on the line, not the suggested one.
    assert result.discount_pct == 0
    assert result.price_status == "MATCH"

    fractional = check_line("DEMO-L243-050", D("50.5"), D("807.50"), CATALOG_ITEM)
    assert fractional.quantity_status == "NOT_FULL_SHIPPERS"
    assert fractional.suggested_quantity == D("48")


def test_below_one_shipper_has_no_suggestion() -> None:
    result = check_line("DEMO-L243-050", D("10"), D("850"), CATALOG_ITEM)
    assert result.quantity_status == "BELOW_ONE_SHIPPER"
    assert result.suggested_quantity is None
    assert result.price_status == "MATCH"


@pytest.mark.parametrize("unit_price", ["807.49", "807.51", "850"])
def test_any_price_difference_is_a_mismatch_in_both_directions(unit_price: str) -> None:
    assert check_line("DEMO-L243-050", D("48"), D(unit_price), CATALOG_ITEM).price_status == "MISMATCH"


def test_missing_po_price_is_flagged_with_the_expected_price() -> None:
    result = check_line("DEMO-L243-050", D("96"), None, CATALOG_ITEM)
    assert result.price_status == "MISSING_PO_PRICE"
    assert result.expected_unit_price == D("765.00")


@pytest.mark.parametrize("quantity", [None, "0", "-5"])
def test_matched_product_without_a_usable_quantity_is_not_checked(quantity: str | None) -> None:
    result = check_line("DEMO-L243-050", None if quantity is None else D(quantity), D("850"), CATALOG_ITEM)
    assert result.product_match_status == "MATCHED"
    assert result.list_price == D("850")
    assert result.shipper_size == 24
    assert (result.price_status, result.quantity_status) == ("NOT_CHECKED", "NOT_CHECKED")
    assert result.discount_pct is None
    assert result.expected_unit_price is None
