"""Each line is taxed at its own rate, checked against the product, and the totals are calculated from the lines."""

from decimal import Decimal

from test_accept_rechecks import EXACT_DEVELOPER, EXACT_HAIR_COLOR
from test_line_checks_api import application as application
from test_line_checks_api import base_application as base_application
from test_line_checks_api import checks_by_line, create_product, request_details
from test_po_ai_pipeline import sample_po
from test_po_review_api import assert_problem, create_request
from test_resolutions_api import item, resolve, resolved

from po_automation.features.line_checks.rules import ProductTerms, check_line, tax_status_for
from po_automation.features.orders.amounts import line_amount, line_tax, order_totals


def test_each_line_is_rounded_half_up_before_the_totals_are_added() -> None:
    assert line_amount(Decimal("3"), Decimal("33.335")) == Decimal("100.01")  # 100.005
    assert line_tax(Decimal("100.05"), Decimal("12.5")) == Decimal("12.51")  # 12.50625
    totals = order_totals([(Decimal("100.01"), Decimal("18")), (Decimal("50.00"), Decimal("5"))])
    # 18.0018 rounds to 18.00 and 2.50 stays: the tax is the sum of the rounded line taxes.
    assert (totals.subtotal, totals.tax_amount, totals.grand_total) == (
        Decimal("150.01"),
        Decimal("20.50"),
        Decimal("170.51"),
    )


def test_totals_are_unknown_while_any_line_lacks_an_amount_or_a_rate() -> None:
    assert order_totals([(Decimal("10"), Decimal("18")), (None, Decimal("18"))]).grand_total is None
    assert order_totals([(Decimal("10"), None)]).subtotal is None
    assert order_totals([]).tax_amount is None
    assert line_amount(None, Decimal("5")) is None


def test_the_line_rate_is_compared_with_the_product_rate() -> None:
    product = ProductTerms(id=1, list_price=Decimal("245"), shipper_size=1, uom="pieces", tax_rate=Decimal("18"))
    assert tax_status_for(Decimal("18.0000"), product) == "MATCH"
    assert tax_status_for(Decimal("12"), product) == "MISMATCH"
    assert tax_status_for(None, product) == "MISSING_PO_TAX"
    untaxed = ProductTerms(id=1, list_price=Decimal("245"), shipper_size=1, uom="pieces")
    assert tax_status_for(Decimal("12"), untaxed) == "NOT_CHECKED"
    # Like price and quantity, tax waits until the line is in the product's unit.
    result = check_line("HC-1N", Decimal("2"), Decimal("245"), product, "Box", Decimal("12"))
    assert (result.unit_status, result.tax_status) == ("MISMATCH", "NOT_CHECKED")


def tax_request(application, rate: str | None) -> int:
    client, *_ = application
    create_product(client, EXACT_HAIR_COLOR)
    create_product(client, EXACT_DEVELOPER)
    po = sample_po()
    po["items"][1]["taxRate"] = rate
    request_id, _ = create_request(application, data=po)
    return request_id


def test_a_different_line_rate_is_flagged_and_our_rate_restores_the_totals(application) -> None:
    client, *_ = application
    request_id = tax_request(application, "12")
    details = request_details(client, request_id)
    check = checks_by_line(details)[2]
    assert check["issues"] == ["TAX_MISMATCH"] and Decimal(check["expectedTaxRate"]) == Decimal("18")
    # 6125.00 at 18% (1102.50) plus 1500.00 at 12% (180.00); the PO printed 8997.50.
    assert details["po"]["totals"] == {"subtotal": "7625.00", "taxAmount": "1282.50", "grandTotal": "8907.50"}
    assert details["printedGrandTotal"] == "8997.50"
    assert "total_mismatch" in {warning["code"] for warning in details["extractionWarnings"]}
    assert_problem(client.post(f"/api/v1/requests/{request_id}/accept"), "requests.unresolved_issues", 422)

    fixed = resolved(client, request_id, 2, issue="TAX_MISMATCH", action="USE_OUR_TAX_RATE")
    assert Decimal(item(fixed, 2)["taxRate"]) == Decimal("18")
    assert fixed["po"]["totals"] == {"subtotal": "7625.00", "taxAmount": "1372.50", "grandTotal": "8997.50"}
    assert "total_mismatch" not in {warning["code"] for warning in fixed["extractionWarnings"]}
    assert fixed["resolutions"][-1] | {"createdAt": None, "id": None} == {
        "id": None,
        "lineNumber": 2,
        "issue": "TAX_MISMATCH",
        "action": "USE_OUR_TAX_RATE",
        "field": "tax_rate",
        "oldValue": "12",
        "newValue": "18",
        "note": None,
        "createdAt": None,
    }
    assert client.post(f"/api/v1/requests/{request_id}/accept").status_code == 200


def test_keeping_the_customer_rate_allows_acceptance_but_locks_the_rate(application) -> None:
    client, *_ = application
    request_id = tax_request(application, "12")
    kept = resolved(
        client, request_id, 2, issue="TAX_MISMATCH", action="KEEP_CUSTOMER_TAX_RATE", note="Agreed concession"
    )
    assert checks_by_line(kept)[2]["keptIssues"] == ["TAX_MISMATCH"]
    items = kept["po"]["items"]
    items[1]["taxRate"] = "5"
    assert_problem(
        client.patch(f"/api/v1/requests/{request_id}", json={"items": items}), "requests.flagged_line_edit", 422
    )
    accepted = client.post(f"/api/v1/requests/{request_id}/accept")
    assert accepted.status_code == 200, accepted.text
    order = client.get(f"/api/v1/purchase-orders/{accepted.json()['purchaseOrderId']}").json()
    assert order["po"]["totals"]["grandTotal"] == "8907.50"


def test_a_line_without_a_rate_blocks_acceptance_until_our_rate_is_used(application) -> None:
    client, *_ = application
    request_id = tax_request(application, None)
    details = request_details(client, request_id)
    assert checks_by_line(details)[2]["issues"] == ["MISSING_PO_TAX"]
    assert details["po"]["totals"] == {"subtotal": None, "taxAmount": None, "grandTotal": None}
    assert_problem(client.post(f"/api/v1/requests/{request_id}/accept"), "requests.invalid_po", 422)
    assert resolve(client, request_id, 2, issue="MISSING_PO_TAX", action="KEEP_CUSTOMER_TAX_RATE").status_code == 422

    fixed = resolved(client, request_id, 2, issue="MISSING_PO_TAX", action="USE_OUR_TAX_RATE")
    assert fixed["po"]["totals"]["grandTotal"] == "8997.50"
    assert client.post(f"/api/v1/requests/{request_id}/accept").status_code == 200
