"""Shared list filters operate before pagination and use stored PO business fields."""

from decimal import Decimal

import pytest
from test_po_ai_pipeline import sample_po
from test_po_review_api import application as application
from test_po_review_api import create_request

from po_automation.infra.database.models.orders import PORequest, PurchaseOrder


def seed_orders(application):
    client, factory, _app, _ai = application
    ids = []
    for number, customer, date, amount in [
        ("A", "Alpha Ltd", "2026-10-01", "10000.00"),
        ("B", "ALPHA LTD", "2026-10-15", "25000.01"),
        ("C", "Beta Ltd", "2026-10-31", "50000.00"),
        ("D", "Alpha Ltd", "2026-11-01", "0.00"),
    ]:
        data = sample_po()
        data.update(poNumber=f"FILTER-{number}-UNIQUE", poDate=date)
        data["buyer"]["name"] = customer
        request_id, _ = create_request(application, data=data)
        accepted = client.post(f"/api/v1/requests/{request_id}/accept")
        assert accepted.status_code == 200, accepted.text
        order_id = accepted.json()["purchaseOrderId"]
        # Totals are calculated from the lines; set the stored values directly to test the amount filters.
        with factory.begin() as session:
            session.get(PORequest, request_id).grand_total = Decimal(amount)
            session.get(PurchaseOrder, order_id).grand_total = Decimal(amount)
        ids.append((request_id, order_id))
    return ids


@pytest.mark.parametrize("route", ["requests", "purchase-orders"])
def test_combined_filters_precede_pagination_and_preserve_sorting(application, route):
    client, _factory, _app, _ai = application
    seed_orders(application)
    params = {
        "customer": "  alpha ltd  ",
        "dateFrom": "2026-10-01",
        "dateTo": "2026-10-15",
        "minAmount": "10000",
        "maxAmount": "25000.01",
        "sortBy": "poNumber",
        "pageSize": 1,
    }
    if route == "requests":
        params.update(status="ACCEPTED", source="UPLOAD")
    first = client.get(f"/api/v1/{route}", params=params)
    assert first.status_code == 200, first.text
    assert first.json()["total"] == 2 and first.json()["totalPages"] == 2
    assert first.json()["items"][0]["poNumber"] == "FILTER-A-UNIQUE"
    params["page"] = 2
    second = client.get(f"/api/v1/{route}", params=params).json()
    assert second["items"][0]["poNumber"] == "FILTER-B-UNIQUE" and second["total"] == 2
    params.update(page=1, search="FILTER-B-UNIQUE")
    searched = client.get(f"/api/v1/{route}", params=params).json()
    assert searched["total"] == 1 and searched["items"][0]["poNumber"] == "FILTER-B-UNIQUE"


@pytest.mark.parametrize("route", ["requests", "purchase-orders"])
def test_open_ranges_zero_exact_amount_and_no_matches(application, route):
    client, _factory, _app, _ai = application
    seed_orders(application)

    def numbers(**params):
        response = client.get(f"/api/v1/{route}", params=params)
        assert response.status_code == 200, response.text
        return {entry["poNumber"].removeprefix("FILTER-").removesuffix("-UNIQUE") for entry in response.json()["items"]}

    assert numbers(dateFrom="2026-10-31") == {"C", "D"}
    assert numbers(dateTo="2026-10-01") == {"A"}
    assert numbers(minAmount="25000.01") == {"B", "C"}
    assert numbers(maxAmount="0") == {"D"}
    assert numbers(minAmount="25000.01", maxAmount="25000.01") == {"B"}
    assert numbers(customer="Missing customer") == set()
    assert numbers(dateFrom="2027-01-01") == set()
    assert numbers(customer="Alpha") == set()  # Selected customer is an exact name, not broad search.


def test_requests_with_unknown_business_fields_remain_until_the_corresponding_filter_is_applied(application):
    client, _factory, _app, _ai = application
    seed_orders(application)
    data = sample_po()
    data.update(poNumber="UNKNOWN", poDate=None)
    data["buyer"]["name"] = None
    data["items"][0]["unitPrice"] = None  # Without a price the total cannot be calculated.
    create_request(application, data=data)
    assert client.get("/api/v1/requests").json()["total"] == 5
    assert client.get("/api/v1/requests", params={"dateFrom": "2026-01-01"}).json()["total"] == 4
    assert client.get("/api/v1/requests", params={"minAmount": "0"}).json()["total"] == 4
    assert client.get("/api/v1/requests", params={"customer": "Alpha Ltd"}).json()["total"] == 3
    assert client.get("/api/v1/customers?scope=requests").json()["total"] == 2


def test_customer_lookup_is_scoped_deduplicated_searchable_and_paginated(application):
    client, _factory, _app, _ai = application
    seed_orders(application)
    for name in ["Only Request", "Percentage% Customer", "Under_score Customer"]:
        data = sample_po()
        data["buyer"]["name"] = name
        create_request(application, data=data)
    create_request(application, extract=False)
    orders = client.get("/api/v1/customers?scope=purchase-orders&pageSize=1").json()
    assert orders["total"] == 2 and orders["totalPages"] == 2
    assert orders["items"][0]["name"].lower() == "alpha ltd"
    assert client.get("/api/v1/customers?scope=purchase-orders&pageSize=1&page=2").json()["items"] == [
        {"name": "Beta Ltd"}
    ]
    requests = client.get("/api/v1/customers?scope=requests").json()
    assert requests["total"] == 5 and len(requests["items"]) == 5
    assert client.get("/api/v1/customers?scope=requests&search=ONLY").json()["items"] == [{"name": "Only Request"}]
    assert client.get("/api/v1/customers", params={"scope": "requests", "search": "%"}).json()["items"] == [
        {"name": "Percentage% Customer"}
    ]
    assert client.get("/api/v1/customers", params={"scope": "requests", "search": "_"}).json()["items"] == [
        {"name": "Under_score Customer"}
    ]
    assert client.get("/api/v1/customers?search=Missing").json()["total"] == 0
    assert client.get("/api/v1/customers?page=999").json()["items"] == []


@pytest.mark.parametrize("route", ["requests", "purchase-orders"])
@pytest.mark.parametrize(
    "params",
    [
        {"dateFrom": "2026-02-30"},
        {"dateFrom": "2026-11-01", "dateTo": "2026-10-01"},
        {"minAmount": "-1"},
        {"maxAmount": "NaN"},
        {"minAmount": "Infinity"},
        {"minAmount": "1.001"},
        {"minAmount": "99999999999999999.99"},
        {"minAmount": "20", "maxAmount": "10"},
        {"customer": "A" * 256},
    ],
)
def test_invalid_ranges_and_values_are_rejected(application, route, params):
    response = application[0].get(f"/api/v1/{route}", params=params)
    assert response.status_code == 422, response.text


@pytest.mark.parametrize("params", [{"scope": "unknown"}, {"page": 0}, {"pageSize": 101}, {"search": "x" * 201}])
def test_invalid_lookup_parameters_are_rejected(application, params):
    assert application[0].get("/api/v1/customers", params=params).status_code == 422
