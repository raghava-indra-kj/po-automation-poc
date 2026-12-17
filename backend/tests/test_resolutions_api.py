"""Reviewer actions resolve flagged lines, are recorded, block acceptance until done, and follow the PO."""

from decimal import Decimal

from test_line_checks_api import HAIR_COLOR, checks_by_line, create_product, request_details
from test_line_checks_api import application as application
from test_line_checks_api import base_application as base_application
from test_po_ai_pipeline import sample_po
from test_po_review_api import assert_problem, create_request

# With HAIR_COLOR (list 250, shipper 24, 2% from 24 units) the sample PO's line 1 (25 at 245) matches the price
# but is not in full shippers, and line 2 ("DEV-20") is not supplied.


def resolve(client, request_id: int, line_number: int, **body):
    return client.post(f"/api/v1/requests/{request_id}/lines/{line_number}/resolutions", json=body)


def resolved(client, request_id: int, line_number: int, **body) -> dict:
    response = resolve(client, request_id, line_number, **body)
    assert response.status_code == 200, response.text
    return response.json()


def item(details: dict, line_number: int) -> dict:
    return next(entry for entry in details["po"]["items"] if entry["lineNumber"] == line_number)


def test_create_product_from_unmatched_line_is_atomic_and_rechecks(application) -> None:
    client, _factory, _app, _ai = application
    request_id, _ = create_request(application)
    before = request_details(client, request_id)
    line = item(before, 2)
    body = {
        "issue": "NOT_SUPPLIED",
        "expectedProductCode": line["productCode"],
        "expectedDescription": line["description"],
        "product": {
            "sku": "DEV-NEW",
            "name": "Developer",
            "uom": "L",
            "shipperSize": 1,
            "listPrice": "301",
            "taxRate": "18",
        },
    }
    url = f"/api/v1/requests/{request_id}/lines/2/product"
    stale = client.post(url, json={**body, "expectedDescription": "stale"})
    assert_problem(stale, "requests.line_changed", 409)
    assert client.get("/api/v1/products", params={"search": "DEV-NEW"}).json()["total"] == 0
    bad_issue = client.post(url, json={**body, "issue": "MISSING_CODE"})
    assert_problem(bad_issue, "requests.issue_not_present", 409)
    assert client.get("/api/v1/products", params={"search": "DEV-NEW"}).json()["total"] == 0
    saved = client.post(url, json=body)
    assert saved.status_code == 200, saved.text
    details = saved.json()
    assert item(details, 2)["productCode"] == "DEV-NEW"
    assert checks_by_line(details)[2]["productMatchStatus"] == "MATCHED"
    assert "PRICE_MISMATCH" in checks_by_line(details)[2]["issues"]
    assert details["resolutions"][-1]["action"] == "MAP_PRODUCT"
    assert client.get("/api/v1/products", params={"search": "DEV-NEW"}).json()["total"] == 1


def test_create_product_from_line_rejects_duplicate_without_changing_line(application) -> None:
    client, _factory, _app, _ai = application
    create_product(client, HAIR_COLOR)
    request_id, _ = create_request(application)
    line = item(request_details(client, request_id), 2)
    response = client.post(
        f"/api/v1/requests/{request_id}/lines/2/product",
        json={
            "issue": "NOT_SUPPLIED",
            "expectedProductCode": line["productCode"],
            "expectedDescription": line["description"],
            "product": HAIR_COLOR,
        },
    )
    assert_problem(response, "products.duplicate_sku", 409)
    assert item(request_details(client, request_id), 2)["productCode"] == line["productCode"]


def test_acceptance_waits_for_product_and_packing_resolutions(application) -> None:
    client, _factory, _app, _ai = application
    create_product(client, HAIR_COLOR)
    developer_id = create_product(
        client,
        {
            "sku": "DEV-20L",
            "name": "Developer 20 vol",
            "uom": "L",
            "shipperSize": 5,
            "listPrice": "300",
            "taxRate": "18",
        },
    )
    request_id, _ = create_request(application)

    blocked = client.post(f"/api/v1/requests/{request_id}/accept")
    assert_problem(blocked, "requests.unresolved_issues", 422)
    assert blocked.json()["data"] == {"blockingIssues": 2}

    details = resolved(
        client,
        request_id,
        2,
        issue="NOT_SUPPLIED",
        action="MAP_PRODUCT",
        productId=developer_id,
        note="  Customer still uses the old code  ",
    )
    assert item(details, 2)["productCode"] == "DEV-20L"
    line_2 = checks_by_line(details)[2]
    assert line_2["productMatchStatus"] == "MATCHED"
    assert line_2["issues"] == []
    assert details["resolutions"][0] | {"id": None, "createdAt": None} == {
        "id": None,
        "lineNumber": 2,
        "issue": "NOT_SUPPLIED",
        "action": "MAP_PRODUCT",
        "field": "product_code",
        "oldValue": "DEV-20",
        "newValue": "DEV-20L",
        "note": "Customer still uses the old code",
        "createdAt": None,
    }

    blocked = client.post(f"/api/v1/requests/{request_id}/accept")
    assert_problem(blocked, "requests.unresolved_issues", 422)
    assert blocked.json()["data"] == {"blockingIssues": 1}
    resolved(client, request_id, 1, issue="NOT_FULL_SHIPPERS", action="KEEP_AS_ORDERED", note="Break carton")
    accepted = client.post(f"/api/v1/requests/{request_id}/accept")
    assert accepted.status_code == 200, accepted.text
    order = client.get(f"/api/v1/purchase-orders/{accepted.json()['purchaseOrderId']}").json()
    assert [entry["productCode"] for entry in order["po"]["items"]] == ["HC-1N", "DEV-20L"]
    assert [(entry["lineNumber"], entry["action"], entry["note"]) for entry in order["resolutions"]] == [
        (2, "MAP_PRODUCT", "Customer still uses the old code"),
        (1, "KEEP_AS_ORDERED", "Break carton"),
    ]
    kept = order["resolutions"][1]
    assert (kept["issue"], kept["field"], kept["oldValue"], kept["newValue"]) == (
        "NOT_FULL_SHIPPERS",
        "quantity",
        "25",
        "25",
    )


def test_use_our_price_updates_the_price_and_line_amount(application) -> None:
    client, _factory, _app, _ai = application
    create_product(client, {**HAIR_COLOR, "listPrice": "260", "taxRate": "18"})  # 2% off 260 = 254.80
    request_id, _ = create_request(application)
    assert checks_by_line(request_details(client, request_id))[1]["priceStatus"] == "MISMATCH"

    details = resolved(client, request_id, 1, issue="PRICE_MISMATCH", action="USE_OUR_PRICE")
    line = item(details, 1)
    assert Decimal(line["unitPrice"]) == Decimal("254.80")
    assert Decimal(line["lineAmount"]) == Decimal("6370.00")  # 25 x 254.80
    assert checks_by_line(details)[1]["priceStatus"] == "MATCH"
    assert details["resolutions"][-1]["oldValue"] == "245"
    assert details["resolutions"][-1]["newValue"] == "254.8"


def test_price_and_tax_cannot_be_kept_as_the_customer_sent_them(application) -> None:
    client, _factory, _app, _ai = application
    create_product(client, {**HAIR_COLOR, "listPrice": "260", "taxRate": "18"})
    request_id, _ = create_request(application)
    for issue, action in (("PRICE_MISMATCH", "KEEP_CUSTOMER_PRICE"), ("TAX_MISMATCH", "KEEP_CUSTOMER_TAX_RATE")):
        assert resolve(client, request_id, 1, issue=issue, action=action).status_code == 422


def test_our_price_keep_quantity_and_remove_actions_let_the_po_be_accepted(application) -> None:
    client, _factory, _app, _ai = application
    create_product(client, {**HAIR_COLOR, "listPrice": "260", "taxRate": "18"})
    request_id, _ = create_request(application)

    details = resolved(client, request_id, 1, issue="PRICE_MISMATCH", action="USE_OUR_PRICE")
    check = checks_by_line(details)[1]
    assert check["priceStatus"] == "MATCH"
    assert check["keptIssues"] == []
    assert Decimal(item(details, 1)["unitPrice"]) == Decimal("254.8")

    details = resolved(client, request_id, 2, issue="NOT_SUPPLIED", action="REMOVE_LINE", note="Not our product")
    assert [entry["lineNumber"] for entry in details["po"]["items"]] == [1]
    assert set(checks_by_line(details)) == {1}
    removal = details["resolutions"][-1]
    assert (removal["action"], removal["field"], removal["oldValue"]) == ("REMOVE_LINE", None, "Developer")

    resolved(client, request_id, 1, issue="NOT_FULL_SHIPPERS", action="KEEP_AS_ORDERED")
    accepted = client.post(f"/api/v1/requests/{request_id}/accept")
    assert accepted.status_code == 200, accepted.text
    order = client.get(f"/api/v1/purchase-orders/{accepted.json()['purchaseOrderId']}").json()
    assert len(order["po"]["items"]) == 1
    assert Decimal(order["po"]["items"][0]["unitPrice"]) == Decimal("254.8")
    assert [entry["action"] for entry in order["resolutions"]] == [
        "USE_OUR_PRICE",
        "REMOVE_LINE",
        "KEEP_AS_ORDERED",
    ]


def test_a_line_not_in_full_cartons_can_be_removed(application) -> None:
    client, _factory, _app, _ai = application
    create_product(client, HAIR_COLOR)
    request_id, _ = create_request(application)
    assert checks_by_line(request_details(client, request_id))[1]["quantityStatus"] == "NOT_FULL_SHIPPERS"
    details = resolved(
        client, request_id, 1, issue="NOT_FULL_SHIPPERS", action="REMOVE_LINE", note="Only full cartons agreed"
    )
    assert [entry["lineNumber"] for entry in details["po"]["items"]] == [2]


def test_quantity_actions_round_to_shippers_and_recheck_the_discount(application) -> None:
    client, _factory, _app, _ai = application
    create_product(client, HAIR_COLOR)
    data = sample_po()
    data["items"][1].update(
        productCode="HC-1N", quantity="10", uom="pieces", unitPrice="250.0000", lineAmount="2500.00"
    )
    request_id, _ = create_request(application, data=data)
    checks = checks_by_line(request_details(client, request_id))
    assert checks[1]["quantityStatus"] == "NOT_FULL_SHIPPERS"
    assert checks[2]["quantityStatus"] == "BELOW_ONE_SHIPPER"

    details = resolved(client, request_id, 1, issue="NOT_FULL_SHIPPERS", action="APPLY_ROUNDED_QTY")
    assert Decimal(item(details, 1)["quantity"]) == Decimal("24")
    assert Decimal(item(details, 1)["lineAmount"]) == Decimal("5880.00")
    assert checks_by_line(details)[1]["issues"] == []

    # Rounding up to one shipper moves the line into the 2% slab, so its 250 price no longer matches.
    details = resolved(client, request_id, 2, issue="BELOW_ONE_SHIPPER", action="ROUND_UP_TO_ONE_SHIPPER")
    assert Decimal(item(details, 2)["quantity"]) == Decimal("24")
    assert checks_by_line(details)[2]["issues"] == ["PRICE_MISMATCH"]


def test_keep_as_ordered_marks_the_warning_kept(application) -> None:
    client, _factory, _app, _ai = application
    create_product(client, HAIR_COLOR)
    request_id, _ = create_request(application)
    details = resolved(client, request_id, 1, issue="NOT_FULL_SHIPPERS", action="KEEP_AS_ORDERED")
    assert checks_by_line(details)[1]["keptIssues"] == ["NOT_FULL_SHIPPERS"]
    assert Decimal(item(details, 1)["quantity"]) == Decimal("25")


def test_invalid_resolutions_are_refused_without_changes(application) -> None:
    client, _factory, _app, _ai = application
    create_product(client, HAIR_COLOR)
    request_id, _ = create_request(application)

    for body in (
        {"issue": "NOT_SUPPLIED", "action": "USE_OUR_PRICE"},  # Not an action for this issue.
        {"issue": "NOT_SUPPLIED", "action": "MAP_PRODUCT"},  # Mapping needs a product.
        {"issue": "NOT_SUPPLIED", "action": "REMOVE_LINE", "productId": 1},  # Only mapping takes a product.
        {"issue": "NOT_SUPPLIED", "action": "REMOVE_LINE", "note": "x" * 2001},
    ):
        assert_problem(resolve(client, request_id, 2, **body), "common.invalid_request", 422)
    assert_problem(
        resolve(client, request_id, 1, issue="PRICE_MISMATCH", action="USE_OUR_PRICE"),
        "requests.issue_not_present",
        409,
    )
    assert_problem(
        resolve(client, request_id, 9, issue="NOT_SUPPLIED", action="REMOVE_LINE"), "requests.line_not_found", 404
    )
    assert_problem(
        resolve(client, request_id, 2, issue="NOT_SUPPLIED", action="MAP_PRODUCT", productId=999),
        "products.not_found",
        404,
    )
    details = request_details(client, request_id)
    assert details["resolutions"] == []
    assert len(details["po"]["items"]) == 2

    assert client.post(f"/api/v1/requests/{request_id}/reject", json={"reason": "Wrong supplier"}).status_code == 200
    assert_problem(
        resolve(client, request_id, 2, issue="NOT_SUPPLIED", action="REMOVE_LINE"), "requests.not_editable", 409
    )
