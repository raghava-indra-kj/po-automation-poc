"""Accept re-checks every line against the current product master instead of trusting saved results."""

from decimal import Decimal

from sqlalchemy import func, select
from test_line_checks_api import HAIR_COLOR, checks_by_line, create_product, request_details
from test_line_checks_api import application as application
from test_line_checks_api import base_application as base_application
from test_po_review_api import assert_problem, create_request
from test_resolutions_api import resolved

from po_automation.infra.database.models.emails import OutboundEmail
from po_automation.infra.database.models.orders import PurchaseOrder, PurchaseOrderItem
from po_automation.infra.database.models.resolutions import PoLineResolution

# Products matching the sample PO exactly: line 1 "HC-1N" (25 at 245) and line 2 "DEV-20" (5 at 300).
EXACT_HAIR_COLOR = {
    "sku": "HC-1N",
    "name": "Hair Color 1N",
    "uom": "pieces",
    "shipperSize": 1,
    "listPrice": "245",
    "taxRate": "18",
}
EXACT_DEVELOPER = {
    "sku": "DEV-20",
    "name": "Developer",
    "uom": "L",
    "shipperSize": 1,
    "listPrice": "300",
    "taxRate": "18",
}


def accept(client, request_id: int):
    return client.post(f"/api/v1/requests/{request_id}/accept")


def assert_nothing_accepted(factory, request_id: int) -> None:
    with factory() as session:
        assert session.scalar(select(func.count(PurchaseOrder.id))) == 0
        assert session.scalar(select(func.count(PoLineResolution.id))) == 0
        decisions = select(func.count(OutboundEmail.id)).where(OutboundEmail.kind.in_(("ACCEPTED", "REJECTED")))
        assert session.scalar(decisions) == 0


def test_product_deleted_after_the_check_blocks_accept_and_shows_the_fresh_flag(application) -> None:
    client, factory, _app, _ai = application
    create_product(client, EXACT_HAIR_COLOR)
    developer_id = create_product(client, EXACT_DEVELOPER)
    request_id, _ = create_request(application)
    assert all(check["issues"] == [] for check in request_details(client, request_id)["lineChecks"])

    assert client.delete(f"/api/v1/products/{developer_id}").status_code == 204
    refused = accept(client, request_id)

    assert_problem(refused, "requests.unresolved_issues", 422)
    assert refused.json()["data"] == {"blockingIssues": 1}
    details = request_details(client, request_id)
    assert details["status"] == "PENDING_REVIEW"
    # The re-check is kept, so the review screen shows why Accept was refused.
    assert checks_by_line(details)[2]["productMatchStatus"] == "NOT_SUPPLIED"
    assert checks_by_line(details)[2]["issues"] == ["NOT_SUPPLIED"]
    assert_nothing_accepted(factory, request_id)


def test_price_or_slab_changed_after_the_check_blocks_accept(application) -> None:
    client, factory, _app, _ai = application
    hair_color_id = create_product(client, EXACT_HAIR_COLOR)
    create_product(client, EXACT_DEVELOPER)
    request_id, _ = create_request(application)

    changed = client.put(
        f"/api/v1/products/{hair_color_id}", json={**EXACT_HAIR_COLOR, "listPrice": "260", "taxRate": "18"}
    )
    assert changed.status_code == 200, changed.text
    assert_problem(accept(client, request_id), "requests.unresolved_issues", 422)
    check = checks_by_line(request_details(client, request_id))[1]
    assert (Decimal(check["listPrice"]), check["priceStatus"]) == (Decimal("260"), "MISMATCH")

    slab = {"minQuantity": "1", "maxQuantity": None, "discountPct": "10"}
    changed = client.put(f"/api/v1/products/{hair_color_id}", json={**EXACT_HAIR_COLOR, "discountSlabs": [slab]})
    assert changed.status_code == 200, changed.text
    assert_problem(accept(client, request_id), "requests.unresolved_issues", 422)
    check = checks_by_line(request_details(client, request_id))[1]
    assert (Decimal(check["expectedUnitPrice"]), check["priceStatus"]) == (Decimal("220.5"), "MISMATCH")
    assert_nothing_accepted(factory, request_id)


def test_product_created_after_the_request_arrived_is_linked_on_accept(application) -> None:
    client, factory, _app, _ai = application
    create_product(client, EXACT_HAIR_COLOR)
    request_id, _ = create_request(application)
    assert checks_by_line(request_details(client, request_id))[2]["productMatchStatus"] == "NOT_SUPPLIED"

    developer_id = create_product(client, EXACT_DEVELOPER)
    accepted = accept(client, request_id)

    assert accepted.status_code == 200, accepted.text
    with factory() as session:
        items = session.scalars(select(PurchaseOrderItem).order_by(PurchaseOrderItem.line_number)).all()
        assert [item.product_id for item in items][1] == developer_id


def test_kept_decisions_stay_resolved_after_the_accept_recheck(application) -> None:
    client, _factory, _app, _ai = application
    create_product(
        client, {**HAIR_COLOR, "listPrice": "260", "taxRate": "18"}
    )  # Line 1: price mismatch, not full shippers.
    create_product(client, EXACT_DEVELOPER)
    request_id, _ = create_request(application)
    resolved(client, request_id, 1, issue="PRICE_MISMATCH", action="KEEP_CUSTOMER_PRICE")
    resolved(client, request_id, 1, issue="NOT_FULL_SHIPPERS", action="KEEP_AS_ORDERED", note="Agreed by phone")

    accepted = accept(client, request_id)

    assert accepted.status_code == 200, accepted.text
    order = client.get(f"/api/v1/purchase-orders/{accepted.json()['purchaseOrderId']}").json()
    # The reviewer's own decisions are the only records; nothing was re-flagged or logged twice.
    assert [(entry["action"], entry["note"]) for entry in order["resolutions"]] == [
        ("KEEP_CUSTOMER_PRICE", None),
        ("KEEP_AS_ORDERED", "Agreed by phone"),
    ]
