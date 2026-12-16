"""Product master changes re-check the requests waiting for review, and products on orders cannot be deleted."""

from decimal import Decimal

from test_accept_rechecks import EXACT_DEVELOPER, EXACT_HAIR_COLOR
from test_line_checks_api import application as application
from test_line_checks_api import base_application as base_application
from test_line_checks_api import checks_by_line, create_product, request_details
from test_po_review_api import assert_problem, create_request


def test_new_product_matches_a_waiting_request_line(application) -> None:
    client, _factory, _app, _ai = application
    create_product(client, EXACT_HAIR_COLOR)
    request_id, _ = create_request(application)
    assert checks_by_line(request_details(client, request_id))[2]["issues"] == ["NOT_SUPPLIED"]

    developer_id = create_product(client, EXACT_DEVELOPER)

    check = checks_by_line(request_details(client, request_id))[2]
    assert (check["productId"], check["productMatchStatus"], check["issues"]) == (developer_id, "MATCHED", [])


def test_price_and_slab_edits_update_the_waiting_request_flags(application) -> None:
    client, _factory, _app, _ai = application
    hair_color_id = create_product(client, EXACT_HAIR_COLOR)
    create_product(client, EXACT_DEVELOPER)
    request_id, _ = create_request(application)

    changed = client.put(
        f"/api/v1/products/{hair_color_id}", json={**EXACT_HAIR_COLOR, "listPrice": "260", "taxRate": "18"}
    )
    assert changed.status_code == 200, changed.text
    check = checks_by_line(request_details(client, request_id))[1]
    assert (Decimal(check["listPrice"]), check["issues"]) == (Decimal("260"), ["PRICE_MISMATCH"])

    slab = {"minQuantity": "1", "maxQuantity": None, "discountPct": "10"}
    changed = client.put(f"/api/v1/products/{hair_color_id}", json={**EXACT_HAIR_COLOR, "discountSlabs": [slab]})
    assert changed.status_code == 200, changed.text
    check = checks_by_line(request_details(client, request_id))[1]
    assert (Decimal(check["expectedUnitPrice"]), check["issues"]) == (Decimal("220.5"), ["PRICE_MISMATCH"])


def test_renamed_sku_moves_the_match_from_the_old_code_to_the_new_one(application) -> None:
    client, _factory, _app, _ai = application
    hair_color_id = create_product(client, EXACT_HAIR_COLOR)
    request_id, _ = create_request(application)
    assert checks_by_line(request_details(client, request_id))[2]["productMatchStatus"] == "NOT_SUPPLIED"

    renamed = client.put(f"/api/v1/products/{hair_color_id}", json={**EXACT_HAIR_COLOR, "sku": " dev-20 "})
    assert renamed.status_code == 200, renamed.text

    checks = checks_by_line(request_details(client, request_id))
    assert checks[1]["productMatchStatus"] == "NOT_SUPPLIED"  # Line 1 still says HC-1N.
    assert (checks[2]["productId"], checks[2]["productMatchStatus"]) == (hair_color_id, "MATCHED")


def test_deleting_a_product_only_used_by_waiting_requests_flags_their_lines(application) -> None:
    client, _factory, _app, _ai = application
    create_product(client, EXACT_HAIR_COLOR)
    developer_id = create_product(client, EXACT_DEVELOPER)
    request_id, _ = create_request(application)

    assert client.delete(f"/api/v1/products/{developer_id}").status_code == 204

    check = checks_by_line(request_details(client, request_id))[2]
    assert (check["productId"], check["productMatchStatus"], check["issues"]) == (
        None,
        "NOT_SUPPLIED",
        ["NOT_SUPPLIED"],
    )


def test_a_product_used_by_an_order_cannot_be_deleted(application) -> None:
    client, _factory, _app, _ai = application
    hair_color_id = create_product(client, EXACT_HAIR_COLOR)
    create_product(client, EXACT_DEVELOPER)
    request_id, _ = create_request(application)
    assert client.post(f"/api/v1/requests/{request_id}/accept").status_code == 200

    assert_problem(client.delete(f"/api/v1/products/{hair_color_id}"), "products.in_use", 409)

    product = client.get(f"/api/v1/products/{hair_color_id}")
    assert product.status_code == 200
    assert product.json()["sku"] == "HC-1N"


def test_accepted_and_rejected_requests_are_never_rechecked(application) -> None:
    client, _factory, _app, _ai = application
    hair_color_id = create_product(client, EXACT_HAIR_COLOR)
    create_product(client, EXACT_DEVELOPER)
    accepted_id, _ = create_request(application)
    rejected_id, _ = create_request(application, filename="second.pdf")
    assert client.post(f"/api/v1/requests/{accepted_id}/accept").status_code == 200
    assert client.post(f"/api/v1/requests/{rejected_id}/reject", json={"reason": "Duplicate"}).status_code == 200
    before = {
        request_id: request_details(client, request_id)["lineChecks"] for request_id in (accepted_id, rejected_id)
    }

    changed = client.put(
        f"/api/v1/products/{hair_color_id}", json={**EXACT_HAIR_COLOR, "listPrice": "260", "taxRate": "18"}
    )
    assert changed.status_code == 200, changed.text

    for request_id, checks in before.items():
        assert request_details(client, request_id)["lineChecks"] == checks
