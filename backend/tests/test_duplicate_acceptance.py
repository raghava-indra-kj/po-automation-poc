import pytest
from sqlalchemy import func, select
from test_po_review_api import application as review_application
from test_po_review_api import assert_problem, create_request

from po_automation.infra.database.models.orders import PORequest, PurchaseOrder

application = review_application


def accept(application, request_id, **options):
    client, *_ = application
    return client.post(f"/api/v1/requests/{request_id}/accept", **options)


def test_duplicate_warning_does_not_create_or_review_an_order(application):
    client, factory, *_ = application
    first, _ = create_request(application)
    existing = accept(application, first).json()["purchaseOrderId"]
    second, _ = create_request(application)
    reference = client.get(f"/api/v1/requests/{second}").json()["reference"]
    response = accept(application, reference)
    assert_problem(response, "orders.duplicate_po", 409)
    assert response.json()["title"] == "Purchase Order Already Exists"
    assert response.json()["data"] == {
        "id": existing,
        "poNumber": client.get(f"/api/v1/purchase-orders/{existing}").json()["po"]["poNumber"],
        "customerName": "Demo Salons",
        "acceptedAt": client.get(f"/api/v1/purchase-orders/{existing}").json()["acceptedAt"],
    }
    assert response.json()["requestId"] == response.headers["x-request-id"]
    with factory() as session:
        assert session.scalar(select(func.count(PurchaseOrder.id))) == 1
        pending = session.get(PORequest, second)
        assert pending.status == "PENDING_REVIEW" and pending.reviewed_at is None


def test_matching_ignores_case_and_surrounding_spaces(application):
    client, factory, *_ = application
    first, _ = create_request(application)
    existing = accept(application, first).json()["purchaseOrderId"]
    with factory.begin() as session:
        order = session.get(PurchaseOrder, existing)
        order.po_number = "  po-123  "
        order.buyer_name = "  DEMO SALONS  "
    second, _ = create_request(application)
    assert client.patch(f"/api/v1/requests/{second}", json={"poNumber": " Po-123 "}).status_code == 200
    assert_problem(accept(application, second), "orders.duplicate_po", 409)


@pytest.mark.parametrize(
    "patch",
    [
        {"buyer": {"name": "Another Customer"}},
        {"poNumber": "ANOTHER-PO"},
        {"buyer": {"name": "Demo Salons East"}},
    ],
)
def test_both_customer_and_po_number_must_match(application, patch):
    client, *_ = application
    first, _ = create_request(application)
    assert accept(application, first).status_code == 200
    second, _ = create_request(application)
    assert client.patch(f"/api/v1/requests/{second}", json=patch).status_code == 200
    assert accept(application, second).status_code == 200


@pytest.mark.parametrize("reject", [False, True])
def test_only_accepted_orders_trigger_a_warning(application, reject):
    client, *_ = application
    first, _ = create_request(application)
    if reject:
        assert client.post(f"/api/v1/requests/{first}/reject", json={"reason": "Not required"}).status_code == 200
    second, _ = create_request(application)
    assert accept(application, second).status_code == 200


def test_explicit_override_and_acceptance_retries_are_idempotent(application):
    _client, factory, *_ = application
    first, _ = create_request(application)
    existing = accept(application, first).json()["purchaseOrderId"]
    second, _ = create_request(application)
    assert_problem(accept(application, second), "orders.duplicate_po", 409)
    result = accept(application, second, json={"allowDuplicate": True})
    assert result.status_code == 200
    new_order = result.json()["purchaseOrderId"]
    assert new_order != existing
    assert accept(application, second).json()["purchaseOrderId"] == new_order
    assert accept(application, second, json={"allowDuplicate": True}).json()["purchaseOrderId"] == new_order
    with factory() as session:
        assert session.scalar(select(func.count(PurchaseOrder.id))) == 2


def test_latest_existing_match_is_returned(application):
    first, _ = create_request(application)
    assert accept(application, first).status_code == 200
    second, _ = create_request(application)
    newest = accept(application, second, json={"allowDuplicate": True}).json()["purchaseOrderId"]
    third, _ = create_request(application)
    assert accept(application, third).json()["data"]["id"] == newest


def test_saved_identity_change_is_checked_on_each_acceptance(application):
    client, *_ = application
    first, _ = create_request(application)
    assert accept(application, first).status_code == 200
    second, _ = create_request(application)
    assert_problem(accept(application, second), "orders.duplicate_po", 409)
    assert client.patch(f"/api/v1/requests/{second}", json={"poNumber": "CORRECTED-PO"}).status_code == 200
    assert accept(application, second).status_code == 200


@pytest.mark.parametrize(
    "body", [{"allowDuplicate": "true"}, {"allowDuplicate": 1}, {"allowDuplicate": None}, {"unexpected": True}]
)
def test_override_requires_a_boolean_and_known_fields(application, body):
    request_id, _ = create_request(application)
    assert accept(application, request_id, json=body).status_code == 422


def test_override_cannot_bypass_required_fields_or_review_status(application):
    client, *_ = application
    request_id, _ = create_request(application)
    assert client.patch(f"/api/v1/requests/{request_id}", json={"items": []}).status_code == 200
    assert_problem(accept(application, request_id, json={"allowDuplicate": True}), "requests.invalid_po", 422)
    assert client.post(f"/api/v1/requests/{request_id}/reject", json={"reason": "Incomplete"}).status_code == 200
    assert_problem(accept(application, request_id, json={"allowDuplicate": True}), "requests.not_editable", 409)


def test_percent_and_underscore_in_po_numbers_are_literal(application):
    client, *_ = application
    first, _ = create_request(application)
    assert client.patch(f"/api/v1/requests/{first}", json={"poNumber": "PO_1%"}).status_code == 200
    assert accept(application, first).status_code == 200
    second, _ = create_request(application)
    assert client.patch(f"/api/v1/requests/{second}", json={"poNumber": "POX123"}).status_code == 200
    assert accept(application, second).status_code == 200
