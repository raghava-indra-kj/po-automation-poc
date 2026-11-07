"""Milestone 1 delivery planning against the accepted PO and its saved allocations."""

from copy import deepcopy
from decimal import Decimal

import pytest
from sqlalchemy import event, select
from test_po_ai_pipeline import sample_po
from test_po_review_api import application as review_application
from test_po_review_api import assert_problem, create_request
from test_resolutions_api import resolved

from po_automation.infra.database.models.customers import CustomerAddress
from po_automation.infra.database.models.orders import PurchaseOrder, PurchaseOrderItem
from po_automation.infra.database.models.products import Product, ProductUnitConversion

application = review_application


@pytest.fixture
def planning_app(application):
    _, factory, *_ = application
    with factory.begin() as session:
        for product in session.scalars(select(Product)):
            product.shipper_size = {"HC-1N": 8, "DEV-20": 12}[product.sku]
    return application


def accept_order(planning_app, *, number="PLANNING-1", blank_ship_to=False):
    client, *_ = planning_app
    po = sample_po()
    po.update(poNumber=number, requestedDeliveryDate="2026-11-12")
    if blank_ship_to:
        po["shipTo"] = {"name": None, "address": None}
    po["items"][0].update(quantity="56", lineAmount="13720.00")
    po["items"][1].update(quantity="24", uom="L", lineAmount="7200.00")
    request_id, _ = create_request(planning_app, data=po)
    response = client.post(f"/api/v1/requests/{request_id}/accept")
    assert response.status_code == 200, response.text
    return f"/api/v1/purchase-orders/{response.json()['purchaseOrderId']}/delivery-plan"


def read_plan(client, url):
    response = client.get(url)
    assert response.status_code == 200, response.text
    return response.json()


def assert_plan_summary(client, url, expected):
    detail = client.get(url.removesuffix("/delivery-plan"))
    assert detail.status_code == 200, detail.text
    assert detail.json()["deliveryPlan"] == expected
    orders = client.get("/api/v1/purchase-orders", params={"pageSize": 1, "search": "PLANNING-1"})
    assert orders.status_code == 200, orders.text
    (row,) = orders.json()["items"]
    assert row["id"] == detail.json()["id"]
    assert row["deliveryPlan"] == expected


def allocation(line, quantity):
    return {"purchaseOrderItemId": line["id"], "quantity": quantity}


def single_delivery(lines):
    return {
        "plannedDeliveryDate": "2026-11-12",
        "items": [allocation(line, line["quantity"]) for line in lines],
    }


def split_plan(lines):
    first, second = lines
    return {
        "splitReason": "Customer requested weekly deliveries.",
        "deliveries": [
            {"plannedDeliveryDate": "2026-11-12", "items": [allocation(first, "32"), allocation(second, "12")]},
            {"plannedDeliveryDate": "2026-11-19", "items": [allocation(first, "24"), allocation(second, "12")]},
        ],
    }


@pytest.mark.parametrize("multiple", [False, True], ids=["single", "multiple"])
def test_accepted_order_draft_reopens_and_confirms_with_frozen_packaging(planning_app, multiple):
    client, factory, *_ = planning_app
    url = accept_order(planning_app)
    initial = read_plan(client, url)
    assert initial["plan"] is None
    assert_plan_summary(client, url, None)
    assert (initial["poNumber"], initial["shipToAddress"], initial["requestedDeliveryDate"]) == (
        "PLANNING-1",
        "Peenya",
        "2026-11-12",
    )
    lines = initial["lines"]
    assert [
        (
            line["lineNumber"],
            Decimal(line["quantity"]),
            line["planningUom"],
            line["shipperSizeSnapshot"],
            line["packingPolicy"],
        )
        for line in lines
    ] == [(1, Decimal(56), "pieces", 8, "FULL_SHIPPERS"), (2, Decimal(24), "L", 12, "FULL_SHIPPERS")]
    assert len({line["id"] for line in lines}) == 2

    # The plan uses the accepted order rather than the current product or address master.
    with factory.begin() as session:
        product = session.get(Product, lines[0]["productId"])
        product.uom, product.shipper_size = "CS", 16
        order = session.get(PurchaseOrder, initial["orderId"])
        address = session.get(CustomerAddress, order.ship_to_address_id)
        address.name, address.address = "New warehouse", "New address"
    assert read_plan(client, url) == initial

    body = split_plan(lines) if multiple else {"deliveries": [single_delivery(lines)]}
    draft = deepcopy(body)
    draft["deliveries"][0]["plannedDeliveryDate"] = None
    draft["deliveries"][0]["items"][0]["quantity"] = "8"
    saved = client.put(url, json=draft)
    assert saved.status_code == 200, saved.text
    assert read_plan(client, url) == saved.json()
    plan = saved.json()["plan"]
    assert (plan["status"], plan["revision"], plan["confirmedAt"]) == ("DRAFT", 1, None)
    assert Decimal(plan["deliveries"][0]["items"][0]["quantity"]) == 8
    assert_plan_summary(client, url, {"status": "DRAFT", "deliveryCount": len(body["deliveries"])})

    confirmed = client.post(f"{url}/confirm", json={**body, "revision": plan["revision"]})
    assert confirmed.status_code == 200, confirmed.text
    final = read_plan(client, url)["plan"]
    assert final == confirmed.json()["plan"]
    assert (final["id"], final["status"], final["revision"]) == (plan["id"], "CONFIRMED", 2)
    assert final["confirmedAt"] is not None
    assert final["splitReason"] == body.get("splitReason")
    assert_plan_summary(client, url, {"status": "CONFIRMED", "deliveryCount": len(body["deliveries"])})
    assert [delivery["sequenceNo"] for delivery in final["deliveries"]] == list(range(1, len(body["deliveries"]) + 1))
    for saved_delivery, submitted in zip(final["deliveries"], body["deliveries"], strict=True):
        assert saved_delivery["plannedDeliveryDate"] == submitted["plannedDeliveryDate"]
        assert {item["purchaseOrderItemId"]: Decimal(item["quantity"]) for item in saved_delivery["items"]} == {
            item["purchaseOrderItemId"]: Decimal(item["quantity"]) for item in submitted["items"]
        }
    attempted_edit = client.put(url, json={**body, "revision": final["revision"]})
    assert_problem(attempted_edit, "delivery_plans.already_confirmed", 409)
    assert read_plan(client, url)["plan"] == final


def test_acceptance_snapshots_selected_address_when_original_po_has_no_ship_to(planning_app):
    client, *_ = planning_app
    url = accept_order(planning_app, blank_ship_to=True)
    loaded = read_plan(client, url)
    assert (loaded["shipToName"], loaded["shipToAddress"]) == ("Warehouse", "Peenya")
    accepted = client.get(url.removesuffix("/delivery-plan"))
    assert accepted.status_code == 200, accepted.text
    source = client.get(f"/api/v1/requests/{accepted.json()['sourceRequestId']}")
    assert source.status_code == 200, source.text
    assert source.json()["po"]["shipTo"] == {"name": None, "address": None}


def test_draft_and_confirmation_reject_invalid_changes_without_replacing_saved_allocations(planning_app):
    client, *_ = planning_app
    url = accept_order(planning_app)
    lines = read_plan(client, url)["lines"]
    split = split_plan(lines)
    saved = client.put(url, json=split)
    assert saved.status_code == 200, saved.text
    before = saved.json()
    current = {**split, "revision": before["plan"]["revision"]}

    excess = deepcopy(current)
    excess["deliveries"][0]["items"][0]["quantity"] = "40"  # 40 + 24 > 56, even though both are whole packs.
    rejected = client.put(url, json=excess)
    assert_problem(rejected, "delivery_plans.invalid_plan", 422)
    assert rejected.json()["data"]["reason"] == "excess_allocation"
    assert read_plan(client, url) == before

    incomplete = deepcopy(current)
    incomplete["deliveries"][0]["items"][0]["quantity"] = "24"
    empty = {**current, "deliveries": [single_delivery(lines), {"plannedDeliveryDate": "2026-11-19", "items": []}]}
    no_date = deepcopy(current)
    no_date["deliveries"][1]["plannedDeliveryDate"] = None
    broken_packs = deepcopy(current)
    broken_packs["deliveries"][0]["items"][0]["quantity"] = "31"
    broken_packs["deliveries"][1]["items"][0]["quantity"] = "25"
    for reason, invalid in (
        ("incomplete_allocation", incomplete),
        ("empty_delivery", empty),
        ("missing_delivery_date", no_date),
        ("missing_split_reason", {**current, "splitReason": " "}),
        ("invalid_pack_quantity", broken_packs),
    ):
        rejected = client.post(f"{url}/confirm", json=invalid)
        assert_problem(rejected, "delivery_plans.invalid_plan", 422)
        assert rejected.json()["data"]["reason"] == reason
        assert read_plan(client, url) == before

    # Saving a new revision makes the older form unsafe to confirm.
    update = client.put(url, json={**current, "splitReason": "Two confirmed arrival dates."})
    assert update.status_code == 200, update.text
    assert update.json()["plan"]["revision"] == before["plan"]["revision"] + 1
    assert_problem(client.post(f"{url}/confirm", json=current), "delivery_plans.stale_revision", 409)
    assert read_plan(client, url) == update.json()


def test_database_failure_rolls_back_plan_confirmation_and_changed_deliveries(planning_app):
    client, factory, *_ = planning_app
    url = accept_order(planning_app)
    lines = read_plan(client, url)["lines"]
    saved = client.put(url, json={"deliveries": [single_delivery(lines)]})
    assert saved.status_code == 200, saved.text
    before = saved.json()
    proposed = {**split_plan(lines), "revision": before["plan"]["revision"]}

    def fail_allocation_insert(_conn, _cursor, statement, _parameters, _context, _executemany):
        if statement.lstrip().upper().startswith("INSERT INTO PLANNED_DELIVERY_ITEMS"):
            raise RuntimeError("Injected allocation write failure")

    engine = factory.kw["bind"]
    event.listen(engine, "before_cursor_execute", fail_allocation_insert)
    try:
        assert_problem(client.post(f"{url}/confirm", json=proposed), "common.internal_error", 500)
    finally:
        event.remove(engine, "before_cursor_execute", fail_allocation_insert)

    assert read_plan(client, url) == before
    assert client.post(f"{url}/confirm", json=proposed).status_code == 200


def test_allocations_cannot_reference_another_accepted_order(planning_app):
    client, *_ = planning_app
    url = accept_order(planning_app)
    other_url = accept_order(planning_app, number="PLANNING-2")
    other_line = read_plan(client, other_url)["lines"][0]
    response = client.put(url, json={"deliveries": [{"items": [allocation(other_line, "8")]}]})
    assert_problem(response, "delivery_plans.invalid_plan", 422)
    assert read_plan(client, url)["plan"] is None
    assert read_plan(client, other_url)["plan"] is None


def test_plan_cannot_confirm_or_supply_a_missing_packing_rule(planning_app):
    client, factory, *_ = planning_app
    url = accept_order(planning_app)
    current = read_plan(client, url)
    # This is how accepted items created before the additive migration are represented.
    with factory.begin() as session:
        item = session.get(PurchaseOrderItem, current["lines"][0]["id"])
        item.planning_uom = item.shipper_size_snapshot = item.packing_policy = None
    legacy = read_plan(client, url)
    first_line = legacy["lines"][0]
    assert (first_line["planningUom"], first_line["shipperSizeSnapshot"], first_line["packingPolicy"]) == (
        None,
        None,
        None,
    )
    body = {"deliveries": [single_delivery(legacy["lines"])]}
    blocked = client.post(f"{url}/confirm", json=body)
    assert_problem(blocked, "delivery_plans.invalid_plan", 422)
    assert blocked.json()["data"]["reason"] == "packing_basis_required"
    assert read_plan(client, url) == legacy

    basis = {
        "purchaseOrderItemId": first_line["id"],
        "planningUom": "pieces",
        "shipperSizeSnapshot": 8,
        "packingPolicy": "FULL_SHIPPERS",
    }
    assert client.put(url, json={**body, "packingBases": [basis]}).status_code == 422
    assert read_plan(client, url) == legacy


def test_acceptance_requires_unit_and_pack_resolutions_before_planning(planning_app):
    client, factory, *_ = planning_app
    with factory.begin() as session:
        product = session.scalar(select(Product).where(Product.sku == "HC-1N"))
        session.add(ProductUnitConversion(product_id=product.id, alternate_unit="Case", unit_key="case", factor=5))
    po = sample_po()
    po["items"][0].update(quantity="11", unitPrice="1225", lineAmount="13475.00", uom="Case")
    po["items"][1].update(quantity="24", uom="L", lineAmount="7200.00")
    request_id, _ = create_request(planning_app, data=po)
    accept_url = f"/api/v1/requests/{request_id}/accept"

    blocked = client.post(accept_url)
    assert_problem(blocked, "requests.unresolved_issues", 422)
    assert blocked.json()["data"] == {"blockingIssues": 1}

    details = client.get(f"/api/v1/requests/{request_id}").json()
    resolved(
        client,
        request_id,
        1,
        issue="UNIT_MISMATCH",
        action="CONFIRM_CONVERSION",
        conversion=details["lineChecks"][0]["unitConversion"],
    )
    blocked = client.post(accept_url)
    assert_problem(blocked, "requests.unresolved_issues", 422)
    assert blocked.json()["data"] == {"blockingIssues": 1}

    resolved(client, request_id, 1, issue="NOT_FULL_SHIPPERS", action="KEEP_AS_ORDERED", note="Break carton")
    accepted = client.post(accept_url)
    assert accepted.status_code == 200, accepted.text
    url = f"/api/v1/purchase-orders/{accepted.json()['purchaseOrderId']}/delivery-plan"
    loaded = read_plan(client, url)
    assert loaded["lines"][0]["packingPolicy"] == "PARTIAL_ALLOWED"
    assert loaded["lines"][0]["planningUom"] == "pieces"
    assert Decimal(loaded["lines"][0]["quantity"]) == 55
    response = client.post(f"{url}/confirm", json={"deliveries": [single_delivery(loaded["lines"])]})
    assert response.status_code == 200, response.text
    assert response.json()["plan"]["status"] == "CONFIRMED"
