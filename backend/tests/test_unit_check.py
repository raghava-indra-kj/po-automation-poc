"""A PO line in a different unit than the product is flagged as a warning; nothing is ever converted."""

from datetime import UTC, datetime
from decimal import Decimal

import pytest
from test_accept_rechecks import EXACT_DEVELOPER, EXACT_HAIR_COLOR
from test_line_checks_api import application as application
from test_line_checks_api import base_application as base_application
from test_line_checks_api import checks_by_line, create_product, request_details
from test_po_review_api import create_request
from test_resolutions_api import resolved

from po_automation.features.emails.templates import discrepancy
from po_automation.features.line_checks.contracts import LineCheck
from po_automation.features.line_checks.rules import ProductTerms, check_line, line_issues, unit_status_for
from po_automation.infra.database.models.orders import PORequest, PORequestItem

PIECES = ProductTerms(1, Decimal("245"), 1, (), "pieces")


@pytest.mark.parametrize(
    ("order_unit", "expected"),
    [
        ("pieces", "MATCH"),
        ("  Pieces ", "MATCH"),
        ("CS", "MISMATCH"),
        ("Pcs", "MISMATCH"),  # No synonym list: the reviewer keeps it.
        (None, "NOT_CHECKED"),
        ("   ", "NOT_CHECKED"),
    ],
)
def test_unit_is_compared_ignoring_case_and_spaces(order_unit, expected) -> None:
    assert unit_status_for(order_unit, "pieces") == expected
    assert check_line("HC-1N", Decimal("2"), Decimal("245"), PIECES, order_unit).unit_status == expected


def test_unit_is_not_checked_without_a_matched_product_and_only_warns() -> None:
    assert check_line("UNKNOWN", Decimal("2"), Decimal("245"), None, "CS").unit_status == "NOT_CHECKED"
    assert check_line("HC-1N", None, None, PIECES, "CS").unit_status == "MISMATCH"
    assert line_issues("MATCHED", "MATCH", "FULL_SHIPPERS", "MISMATCH") == ["UNIT_MISMATCH"]


def flag_line_one_in_cases(client, request_id: int) -> dict:
    items = request_details(client, request_id)["po"]["items"]
    items[0] = {**items[0], "uom": "CS"}
    saved = client.patch(f"/api/v1/requests/{request_id}", json={"items": items})
    assert saved.status_code == 200, saved.text
    return saved.json()


def test_a_different_unit_is_flagged_and_does_not_block_accept(application) -> None:
    client, _factory, _app, _ai = application
    create_product(client, EXACT_HAIR_COLOR)
    create_product(client, EXACT_DEVELOPER)
    request_id, _ = create_request(application)
    checks = checks_by_line(request_details(client, request_id))
    assert (checks[1]["unitStatus"], checks[2]["unitStatus"]) == ("MATCH", "NOT_CHECKED")  # Line 2 has no unit.

    check = checks_by_line(flag_line_one_in_cases(client, request_id))[1]
    assert (check["unitStatus"], check["productUom"], check["issues"]) == ("MISMATCH", "pieces", ["UNIT_MISMATCH"])

    accepted = client.post(f"/api/v1/requests/{request_id}/accept")
    assert accepted.status_code == 200, accepted.text
    order = client.get(f"/api/v1/purchase-orders/{accepted.json()['purchaseOrderId']}").json()
    kept = order["resolutions"][0]
    assert (kept["lineNumber"], kept["issue"], kept["action"], kept["field"]) == (
        1,
        "UNIT_MISMATCH",
        "KEEP_AS_ORDERED",
        "quantity",
    )


def test_keep_as_ordered_resolves_the_unit_until_the_quantity_changes(application) -> None:
    client, _factory, _app, _ai = application
    create_product(client, EXACT_HAIR_COLOR)
    create_product(client, EXACT_DEVELOPER)
    request_id, _ = create_request(application)
    flag_line_one_in_cases(client, request_id)

    details = resolved(client, request_id, 1, issue="UNIT_MISMATCH", action="KEEP_AS_ORDERED", note="Sold per piece")
    assert checks_by_line(details)[1]["keptIssues"] == ["UNIT_MISMATCH"]

    # A line flagged only for its unit stays editable; a new quantity asks for the decision again.
    items = details["po"]["items"]
    items[0] = {**items[0], "quantity": "24"}
    saved = client.patch(f"/api/v1/requests/{request_id}", json={"items": items})
    assert saved.status_code == 200, saved.text
    assert checks_by_line(saved.json())[1]["keptIssues"] == []


def test_correcting_the_unit_clears_the_flag(application) -> None:
    client, _factory, _app, _ai = application
    create_product(client, EXACT_HAIR_COLOR)
    create_product(client, EXACT_DEVELOPER)
    request_id, _ = create_request(application)
    items = flag_line_one_in_cases(client, request_id)["po"]["items"]

    items[0] = {**items[0], "uom": "Pieces", "quantity": "25"}
    saved = client.patch(f"/api/v1/requests/{request_id}", json={"items": items})

    assert saved.status_code == 200, saved.text
    check = checks_by_line(saved.json())[1]
    assert (check["unitStatus"], check["issues"]) == ("MATCH", [])


def test_discrepancy_email_names_both_units() -> None:
    request = PORequest(reference="REQ-7K9M2X8P4Q6D", po_number="PO-1")
    item = PORequestItem(line_number=1, product_code="HC-1N", quantity=Decimal("2"), uom="CS")
    check = LineCheck.model_validate(
        {
            "line_number": 1,
            "product_id": 1,
            "product_name": "Hair Color 1N",
            "product_match_status": "MATCHED",
            "list_price": Decimal("245"),
            "discount_pct": Decimal("0"),
            "expected_unit_price": Decimal("245"),
            "price_status": "MATCH",
            "shipper_size": 1,
            "suggested_quantity": None,
            "quantity_status": "FULL_SHIPPERS",
            "product_uom": "pieces",
            "unit_status": "MISMATCH",
            "issues": ["UNIT_MISMATCH"],
            "kept_issues": [],
            "checked_at": datetime(2026, 10, 31, tzinfo=UTC),
        },
        by_name=True,
    )

    email = discrepancy(request, [check], [item])

    assert email is not None
    assert "Line 1 (HC-1N): ordered in CS, but we sell this product per pieces." in email.body
