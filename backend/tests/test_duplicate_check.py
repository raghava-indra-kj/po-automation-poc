import pytest
from test_po_review_api import application as review_application
from test_po_review_api import assert_problem, create_request

application = review_application


def check(client, request_id, customer="Demo Salons", po="D-2026-110"):
    return client.post(
        f"/api/v1/requests/{request_id}/duplicate-check", json={"customerName": customer, "poNumber": po}
    )


def test_lookup_uses_draft_identity_without_modifying_saved_request(application):
    client, *_ = application
    first, _ = create_request(application)
    existing = client.post(f"/api/v1/requests/{first}/accept").json()["purchaseOrderId"]
    second, _ = create_request(application)
    client.patch(f"/api/v1/requests/{second}", json={"poNumber": "OTHER-PO", "buyer": {"name": "Other Customer"}})
    before = client.get(f"/api/v1/requests/{second}").json()
    response = check(client, before["reference"], "  DEMO SALONS  ", "  d-2026-110  ")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json()["existingOrder"]["id"] == existing
    assert client.get(f"/api/v1/requests/{second}").json() == before
    assert check(client, second, "Other Customer", "OTHER-PO").json() == {"existingOrder": None}


def test_lookup_excludes_own_order_and_returns_latest_other_match(application):
    client, *_ = application
    first, _ = create_request(application)
    first_order = client.post(f"/api/v1/requests/{first}/accept").json()["purchaseOrderId"]
    assert check(client, first).json() == {"existingOrder": None}
    second, _ = create_request(application)
    newest = client.post(f"/api/v1/requests/{second}/accept", json={"allowDuplicate": True}).json()["purchaseOrderId"]
    third, _ = create_request(application)
    assert check(client, third).json()["existingOrder"]["id"] == newest
    assert check(client, second).json()["existingOrder"]["id"] == first_order


@pytest.mark.parametrize("reject", [False, True])
def test_lookup_does_not_match_unaccepted_requests(application, reject):
    client, *_ = application
    first, _ = create_request(application)
    if reject:
        client.post(f"/api/v1/requests/{first}/reject", json={"reason": "Not required"})
    second, _ = create_request(application)
    assert check(client, second).json() == {"existingOrder": None}


@pytest.mark.parametrize(
    "customer,po", [("", "D-2026-110"), ("Demo Salons", " "), ("Other", "D-2026-110"), ("Demo Salons", "Other")]
)
def test_incomplete_or_different_identity_does_not_match(application, customer, po):
    client, *_ = application
    first, _ = create_request(application)
    client.post(f"/api/v1/requests/{first}/accept")
    second, _ = create_request(application)
    assert check(client, second, customer, po).json() == {"existingOrder": None}


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"customerName": "x", "poNumber": "x" * 101},
        {"customerName": "x" * 256, "poNumber": "x"},
        {"customerName": None, "poNumber": "x"},
        {"customerName": "x", "poNumber": "x", "unexpected": True},
    ],
)
def test_lookup_validates_input(application, body):
    client, *_ = application
    request_id, _ = create_request(application)
    assert client.post(f"/api/v1/requests/{request_id}/duplicate-check", json=body).status_code == 422


def test_lookup_requires_existing_request(application):
    client, *_ = application
    assert check(client, 999).status_code == 404


def test_acceptance_rechecks_after_a_successful_no_match_lookup(application):
    client, *_ = application
    first, _ = create_request(application)
    second, _ = create_request(application)
    assert check(client, second).json() == {"existingOrder": None}
    client.post(f"/api/v1/requests/{first}/accept")
    assert_problem(client.post(f"/api/v1/requests/{second}/accept"), "orders.duplicate_po", 409)
