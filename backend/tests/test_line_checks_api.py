"""Line checks run after extraction and on saved line edits, and are returned with each request."""

from decimal import Decimal

import pytest
from sqlalchemy import delete, func, select
from test_po_ai_pipeline import sample_po
from test_po_review_api import application as review_application
from test_po_review_api import assert_problem, create_request

from po_automation.features.line_checks.backfill import check_pending_requests
from po_automation.infra.database.models.line_checks import PoLineCheck
from po_automation.infra.database.models.orders import PORequest
from po_automation.infra.database.models.products import Product

base_application = review_application


@pytest.fixture
def application(base_application):
    """These tests build their own product master, so start without the shared sample products."""
    _client, factory, _app, _ai = base_application
    with factory.begin() as session:
        session.execute(delete(Product))
    return base_application


# The sample PO has line 1 "HC-1N" (25 pieces at 245.0000) and line 2 "DEV-20" (5 at 300.0000).
HAIR_COLOR = {
    "sku": "HC-1N",
    "name": "Hair Color 1N",
    "uom": "pieces",
    "shipperSize": 24,
    "listPrice": "250",
    "discountSlabs": [
        {"minQuantity": "1", "maxQuantity": "23", "discountPct": "0"},
        {"minQuantity": "24", "maxQuantity": None, "discountPct": "2"},
    ],
}


def create_product(client, body: dict[str, object]) -> int:
    response = client.post("/api/v1/products", json=body)
    assert response.status_code == 201, response.text
    return response.json()["id"]


def request_details(client, request_id: int) -> dict:
    response = client.get(f"/api/v1/requests/{request_id}")
    assert response.status_code == 200, response.text
    return response.json()


def checks_by_line(details: dict) -> dict[int, dict]:
    return {check["lineNumber"]: check for check in details["lineChecks"]}


def test_extraction_checks_every_line_against_the_product_master(application) -> None:
    client, _factory, _app, _ai = application
    product_id = create_product(client, HAIR_COLOR)
    request_id, _document_id = create_request(application)

    checks = checks_by_line(request_details(client, request_id))
    assert set(checks) == {1, 2}

    line_1 = checks[1]
    assert line_1["productId"] == product_id
    assert line_1["productName"] == "Hair Color 1N"
    assert line_1["productMatchStatus"] == "MATCHED"
    assert Decimal(line_1["listPrice"]) == Decimal("250")
    assert Decimal(line_1["discountPct"]) == Decimal("2")
    assert Decimal(line_1["expectedUnitPrice"]) == Decimal("245")
    assert line_1["priceStatus"] == "MATCH"
    assert line_1["shipperSize"] == 24
    assert line_1["quantityStatus"] == "NOT_FULL_SHIPPERS"
    assert Decimal(line_1["suggestedQuantity"]) == Decimal("24")
    assert line_1["checkedAt"].endswith("Z") or line_1["checkedAt"].endswith("+00:00")

    line_2 = checks[2]
    assert line_2["productMatchStatus"] == "NOT_SUPPLIED"
    assert line_2["productId"] is None
    assert line_2["priceStatus"] == "NOT_CHECKED"
    assert line_2["quantityStatus"] == "NOT_CHECKED"


def test_product_codes_match_skus_ignoring_case_and_spaces(application) -> None:
    client, _factory, _app, _ai = application
    create_product(client, {**HAIR_COLOR, "sku": "hc-1n"})
    data = sample_po()
    data["items"][0]["productCode"] = "  HC-1N "
    data["items"][1]["productCode"] = None
    request_id, _document_id = create_request(application, data=data)

    checks = checks_by_line(request_details(client, request_id))
    assert checks[1]["productMatchStatus"] == "MATCHED"
    assert checks[2]["productMatchStatus"] == "MISSING_CODE"


def test_saving_lines_rechecks_them_but_header_edits_do_not(application) -> None:
    client, factory, _app, _ai = application
    create_product(client, HAIR_COLOR)
    request_id, _document_id = create_request(application)
    before = request_details(client, request_id)
    assert checks_by_line(before)[1]["quantityStatus"] == "NOT_FULL_SHIPPERS"

    header_only = client.patch(f"/api/v1/requests/{request_id}", json={"notes": "Checked by phone"})
    assert header_only.status_code == 200, header_only.text
    assert header_only.json()["lineChecks"] == before["lineChecks"]

    # Unflagged fields of flagged lines can still be edited, and a new line is checked when saved.
    items = before["po"]["items"]
    items[0] = {**items[0], "description": "Hair Color 1N (natural black)"}
    new_line = {**items[0], "lineNumber": 3, "quantity": "48", "unitPrice": "250"}
    saved = client.patch(f"/api/v1/requests/{request_id}", json={"items": [*items, new_line]})
    assert saved.status_code == 200, saved.text

    checks = checks_by_line(saved.json())
    assert checks[1]["quantityStatus"] == "NOT_FULL_SHIPPERS"
    assert checks[3]["quantityStatus"] == "FULL_SHIPPERS"
    assert checks[3]["suggestedQuantity"] is None
    assert checks[3]["priceStatus"] == "MISMATCH"  # 250 on the PO, 245 expected after the 2% slab
    assert Decimal(checks[3]["expectedUnitPrice"]) == Decimal("245")
    assert checks[3]["issues"] == ["PRICE_MISMATCH"]
    with factory() as session:
        assert session.scalar(select(func.count()).select_from(PoLineCheck)) == 3


def test_flagged_lines_change_only_through_resolution_actions(application) -> None:
    client, _factory, _app, _ai = application
    create_product(client, HAIR_COLOR)
    request_id, _document_id = create_request(application)
    items = request_details(client, request_id)["po"]["items"]

    for changed in (
        [{**items[0], "quantity": "24"}, items[1]],
        [{**items[0], "unitPrice": "200"}, items[1]],
        [items[0], {**items[1], "productCode": "HC-1N"}],
        [items[0]],  # Removing a flagged line also needs its action.
    ):
        response = client.patch(f"/api/v1/requests/{request_id}", json={"items": changed})
        assert_problem(response, "requests.flagged_line_edit", 422)
    assert [item["quantity"] for item in request_details(client, request_id)["po"]["items"]] == ["25.000", "5.000"]


def test_later_master_changes_keep_saved_results_until_lines_are_saved(application) -> None:
    client, _factory, _app, _ai = application
    product_id = create_product(client, HAIR_COLOR)
    request_id, _document_id = create_request(application)

    changed = client.put(f"/api/v1/products/{product_id}", json={**HAIR_COLOR, "listPrice": "300"})
    assert changed.status_code == 200, changed.text
    check = checks_by_line(request_details(client, request_id))[1]
    assert Decimal(check["listPrice"]) == Decimal("250")
    assert check["priceStatus"] == "MATCH"

    assert client.delete(f"/api/v1/products/{product_id}").status_code == 204
    check = checks_by_line(request_details(client, request_id))[1]
    assert check["productId"] is None
    assert check["productName"] is None
    assert check["productMatchStatus"] == "MATCHED"  # The saved result is not rewritten.


def test_requests_still_processing_have_no_checks(application) -> None:
    client, _factory, _app, _ai = application
    request_id, _document_id = create_request(application, extract=False)
    details = request_details(client, request_id)
    assert details["status"] == "PROCESSING"
    assert details["lineChecks"] == []


def test_backfill_checks_only_pending_review_requests(application) -> None:
    client, factory, _app, _ai = application
    # Products matching the sample PO exactly, so the second request can be accepted.
    create_product(
        client, {"sku": "HC-1N", "name": "Hair Color 1N", "uom": "pieces", "shipperSize": 1, "listPrice": "245"}
    )
    create_product(client, {"sku": "DEV-20", "name": "Developer", "uom": "L", "shipperSize": 1, "listPrice": "300"})
    pending_id, _ = create_request(application)
    accepted_id, _ = create_request(application, data={**sample_po(), "poNumber": "D-2026-111"})
    assert client.post(f"/api/v1/requests/{accepted_id}/accept").status_code == 200
    with factory.begin() as session:
        # Simulate requests that were waiting for review before line checks existed.
        session.execute(delete(PoLineCheck))

    assert check_pending_requests(factory) == 1

    assert checks_by_line(request_details(client, pending_id))[1]["productMatchStatus"] == "MATCHED"
    assert request_details(client, accepted_id)["lineChecks"] == []
    with factory() as session:
        assert session.scalar(select(PORequest.status).where(PORequest.id == accepted_id)) == "ACCEPTED"

    # Running it again replaces the results rather than adding to them.
    assert check_pending_requests(factory) == 1
    with factory() as session:
        assert session.scalar(select(func.count()).select_from(PoLineCheck)) == 2
