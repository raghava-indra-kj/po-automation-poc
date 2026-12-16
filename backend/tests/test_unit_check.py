"""Flag order units that differ from the product unit and require a review decision."""

from datetime import UTC, datetime
from decimal import Decimal

import pytest
from test_accept_rechecks import EXACT_DEVELOPER, EXACT_HAIR_COLOR
from test_line_checks_api import application as application
from test_line_checks_api import base_application as base_application
from test_line_checks_api import checks_by_line, create_product, request_details
from test_po_ai_pipeline import sample_po
from test_po_review_api import assert_problem, create_request
from test_resolutions_api import resolved

from po_automation.features.emails.templates import discrepancy
from po_automation.features.line_checks.contracts import LineCheck
from po_automation.features.line_checks.rules import (
    ProductTerms,
    check_line,
    line_issues,
    preview_unit_conversion,
    unit_status_for,
)
from po_automation.infra.database.models.orders import PORequest, PORequestItem

PIECES = ProductTerms(1, Decimal("245"), 1, (), "pieces")


@pytest.mark.parametrize(
    ("order_unit", "expected"),
    [
        ("pieces", "MATCH"),
        ("  Pieces ", "MATCH"),
        ("CS", "MISMATCH"),
        ("Pcs", "MISMATCH"),
        (None, "MISSING"),
        ("   ", "MISSING"),
    ],
)
def test_unit_is_compared_ignoring_case_and_spaces(order_unit, expected) -> None:
    assert unit_status_for(order_unit, "pieces") == expected
    assert check_line("HC-1N", Decimal("2"), Decimal("245"), PIECES, order_unit).unit_status == expected


def test_unit_is_checked_when_the_product_matches() -> None:
    assert check_line("UNKNOWN", Decimal("2"), Decimal("245"), None, "CS").unit_status == "NOT_CHECKED"
    assert check_line("HC-1N", None, None, PIECES, "CS").unit_status == "MISMATCH"
    assert line_issues("MATCHED", "MATCH", "FULL_SHIPPERS", "MISMATCH") == ["UNIT_MISMATCH"]


def flag_line_one_in_cases(client, request_id: int) -> dict:
    items = request_details(client, request_id)["po"]["items"]
    items[0] = {**items[0], "uom": "CS"}
    saved = client.patch(f"/api/v1/requests/{request_id}", json={"items": items})
    assert saved.status_code == 200, saved.text
    return saved.json()


def test_conversion_standardizes_price_and_quantity_before_acceptance(application) -> None:
    client, _factory, _app, _ai = application
    create_product(
        client, {**EXACT_HAIR_COLOR, "shipperSize": 20, "unitConversions": [{"alternateUnit": "CS", "factor": "20"}]}
    )
    create_product(client, EXACT_DEVELOPER)
    po = sample_po()
    po["items"][0] |= {"uom": "cs", "quantity": "2", "unitPrice": "4900", "lineAmount": "9800"}
    request_id, _ = create_request(application, data=po)
    check = checks_by_line(request_details(client, request_id))[1]
    assert (check["unitStatus"], check["productUom"], check["issues"]) == ("MISMATCH", "pieces", ["UNIT_MISMATCH"])
    assert (check["priceStatus"], check["quantityStatus"]) == ("NOT_CHECKED", "NOT_CHECKED")
    preview = check["unitConversion"]
    assert (preview["alternateUnit"], preview["standardUnit"]) == ("cs", "pieces")
    assert preview["productId"] == check["productId"]
    assert not preview["requiresPriceBasisConfirmation"]
    assert [
        Decimal(preview[key]) for key in ("factor", "sourceQuantity", "sourceUnitPrice", "quantity", "unitPrice")
    ] == [Decimal(20), Decimal(2), Decimal(4900), Decimal(40), Decimal(245)]

    blocked = client.post(f"/api/v1/requests/{request_id}/accept")
    assert_problem(blocked, "requests.unresolved_issues", 422)
    converted = resolved(client, request_id, 1, issue="UNIT_MISMATCH", action="CONFIRM_CONVERSION", conversion=preview)
    check = checks_by_line(converted)[1]
    assert (check["unitStatus"], check["priceStatus"], check["quantityStatus"], check["issues"]) == (
        "MATCH",
        "MATCH",
        "FULL_SHIPPERS",
        [],
    )
    accepted = client.post(f"/api/v1/requests/{request_id}/accept")
    assert accepted.status_code == 200, accepted.text
    order = client.get(f"/api/v1/purchase-orders/{accepted.json()['purchaseOrderId']}").json()
    item = order["po"]["items"][0]
    assert item["uom"] == "pieces"
    assert [Decimal(item[key]) for key in ("quantity", "unitPrice", "lineAmount")] == [
        Decimal(40),
        Decimal(245),
        Decimal(9800),
    ]
    history = order["resolutions"][0]
    assert (history["lineNumber"], history["issue"], history["action"], history["unitConversion"]) == (
        1,
        "UNIT_MISMATCH",
        "CONFIRM_CONVERSION",
        preview,
    )


def test_rule_and_source_changes_make_a_conversion_preview_stale(application) -> None:
    client, _factory, _app, _ai = application
    product = {**EXACT_HAIR_COLOR, "unitConversions": [{"alternateUnit": "CS", "factor": "1"}]}
    product_id = create_product(client, product)
    create_product(client, EXACT_DEVELOPER)
    request_id, _ = create_request(application)
    details = flag_line_one_in_cases(client, request_id)
    preview = checks_by_line(details)[1]["unitConversion"]
    assert preview and Decimal(preview["factor"]) == 1
    url = f"/api/v1/requests/{request_id}/lines/1/resolutions"
    command = {"issue": "UNIT_MISMATCH", "action": "CONFIRM_CONVERSION", "conversion": preview}
    updated = client.put(
        f"/api/v1/products/{product_id}", json={**product, "unitConversions": [{"alternateUnit": "CS", "factor": "5"}]}
    )
    assert updated.status_code == 200, updated.text
    assert_problem(client.post(url, json=command), "requests.conversion_changed", 409)
    new_preview = checks_by_line(request_details(client, request_id))[1]["unitConversion"]
    assert Decimal(new_preview["factor"]) == 5

    items = details["po"]["items"]
    items[0] |= {"quantity": "24", "lineAmount": "5880"}
    saved = client.patch(f"/api/v1/requests/{request_id}", json={"items": items})
    assert saved.status_code == 200, saved.text
    assert_problem(client.post(url, json={**command, "conversion": new_preview}), "requests.conversion_changed", 409)
    assert saved.json()["resolutions"] == details["resolutions"]

    refreshed_preview = checks_by_line(saved.json())[1]["unitConversion"]
    other_product_id = create_product(
        client, {**product, "sku": "HC-2N", "unitConversions": [{"alternateUnit": "CS", "factor": "5"}]}
    )
    items[0]["productCode"] = "HC-2N"
    saved = client.patch(f"/api/v1/requests/{request_id}", json={"items": items})
    assert saved.status_code == 200, saved.text
    assert checks_by_line(saved.json())[1]["unitConversion"] == {**refreshed_preview, "productId": other_product_id}
    assert_problem(
        client.post(url, json={**command, "conversion": refreshed_preview}), "requests.conversion_changed", 409
    )


def test_an_unmapped_unit_blocks_acceptance(application) -> None:
    client, *_ = application
    create_product(client, EXACT_HAIR_COLOR)
    create_product(client, EXACT_DEVELOPER)
    request_id, _ = create_request(application)
    items = request_details(client, request_id)["po"]["items"]
    items[0]["uom"] = "Box"
    saved = client.patch(f"/api/v1/requests/{request_id}", json={"items": items})
    assert saved.status_code == 200, saved.text
    check = checks_by_line(saved.json())[1]
    assert check["issues"] == ["UNIT_MISMATCH"]
    assert check["unitConversionProblem"] == "MISSING_RULE" and check["unitConversion"] is None
    assert_problem(client.post(f"/api/v1/requests/{request_id}/accept"), "requests.unresolved_issues", 422)


def test_a_line_without_a_unit_is_its_own_issue_and_takes_our_unit(application) -> None:
    client, *_ = application
    create_product(client, EXACT_HAIR_COLOR)
    create_product(client, EXACT_DEVELOPER)
    po = sample_po()
    po["items"][0]["uom"] = None
    request_id, _ = create_request(application, data=po)
    check = checks_by_line(request_details(client, request_id))[1]
    # Not a unit difference: there is nothing to convert, and the other checks wait for a unit.
    assert check["issues"] == ["MISSING_UNIT"]
    assert check["unitStatus"] == "MISSING"
    assert (check["priceStatus"], check["quantityStatus"], check["taxStatus"]) == ("NOT_CHECKED",) * 3
    assert check["unitConversion"] is None and check["unitConversionProblem"] is None

    details = resolved(client, request_id, 1, issue="MISSING_UNIT", action="USE_OUR_UNIT")
    assert details["po"]["items"][0]["uom"] == EXACT_HAIR_COLOR["uom"]
    assert checks_by_line(details)[1]["issues"] == []
    entry = details["resolutions"][-1]
    assert (entry["action"], entry["field"], entry["oldValue"], entry["newValue"]) == (
        "USE_OUR_UNIT",
        "uom",
        None,
        EXACT_HAIR_COLOR["uom"],
    )
    assert client.post(f"/api/v1/requests/{request_id}/accept").status_code == 200


def test_conversion_without_a_source_amount_requires_explicit_price_basis_confirmation(application) -> None:
    client, *_ = application
    create_product(client, {**EXACT_HAIR_COLOR, "unitConversions": [{"alternateUnit": "CS", "factor": "20"}]})
    create_product(client, EXACT_DEVELOPER)
    po = sample_po()
    po["items"][0] |= {"uom": "CS", "quantity": "2", "unitPrice": "4900", "lineAmount": None}
    request_id, _ = create_request(application, data=po)
    preview = checks_by_line(request_details(client, request_id))[1]["unitConversion"]
    assert preview["requiresPriceBasisConfirmation"]
    body = {"issue": "UNIT_MISMATCH", "action": "CONFIRM_CONVERSION", "conversion": preview}
    url = f"/api/v1/requests/{request_id}/lines/1/resolutions"
    assert_problem(client.post(url, json=body), "requests.price_basis_unconfirmed", 422)
    converted = client.post(url, json={**body, "priceBasisConfirmed": True})
    assert converted.status_code == 200, converted.text
    assert converted.json()["resolutions"][0]["unitConversion"] == preview


@pytest.mark.parametrize(
    ("factor", "quantity", "price", "line_amount", "problem"),
    [
        ("20", "2", "420", "16800", "PRICE_BASIS_UNCLEAR"),
        ("20", "0", "420", None, "MISSING_QUANTITY"),
        ("0.0001", "1", "420", None, "UNSUPPORTED_PRECISION"),
        ("3", "100", "100", None, "UNSUPPORTED_PRECISION"),
    ],
)
def test_unsafe_conversion_is_explained(factor, quantity, price, line_amount, problem) -> None:
    assert preview_unit_conversion(
        "Case",
        "Tube",
        Decimal(factor),
        Decimal(quantity),
        Decimal(price),
        Decimal(line_amount) if line_amount else None,
        product_id=1,
    ) == (None, problem)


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


@pytest.mark.parametrize(("target_unit", "target_quantity"), [("pieces", "25"), ("CS", "5")])
def test_a_unit_we_do_not_stock_is_converted_on_the_line_without_changing_the_product(
    application, target_unit, target_quantity
) -> None:
    client, *_ = application
    create_product(client, {**EXACT_HAIR_COLOR, "unitConversions": [{"alternateUnit": "CS", "factor": "5"}]})
    create_product(client, EXACT_DEVELOPER)
    po = sample_po()
    po["items"][0] |= {"uom": "Box", "quantity": "5", "unitPrice": "1225", "lineAmount": "6125"}
    request_id, _ = create_request(application, data=po)
    assert checks_by_line(request_details(client, request_id))[1]["unitConversionProblem"] == "MISSING_RULE"

    body = {"targetUnit": target_unit, "targetQuantity": target_quantity, "note": "Customer box = 5 pieces"}
    details = resolved(client, request_id, 1, issue="UNIT_MISMATCH", action="CONVERT_TO_OUR_UNIT", **body)
    line = details["po"]["items"][0]
    # Restated in our unit: the quoted amount stays, so the price follows the new quantity.
    assert (line["uom"], Decimal(line["quantity"]), Decimal(line["unitPrice"])) == ("pieces", 25, 245)
    assert checks_by_line(details)[1]["issues"] == []
    conversion = details["resolutions"][-1]["unitConversion"]
    assert (conversion["alternateUnit"], conversion["sourceQuantity"], conversion["quantity"]) == (
        "Box",
        "5.000",
        "25.000",
    )
    product = client.get("/api/v1/products", params={"search": "HC-1N"}).json()["items"][0]
    rules = client.get(f"/api/v1/products/{product['id']}").json()["unitConversions"]
    assert [rule["alternateUnit"] for rule in rules] == ["CS"]  # Box was not added to the master.


def test_converting_to_a_unit_the_product_does_not_have_is_refused(application) -> None:
    client, *_ = application
    create_product(client, EXACT_HAIR_COLOR)
    create_product(client, EXACT_DEVELOPER)
    po = sample_po()
    po["items"][0]["uom"] = None
    request_id, _ = create_request(application, data=po)
    url = f"/api/v1/requests/{request_id}/lines/1/resolutions"
    body = {"issue": "MISSING_UNIT", "action": "CONVERT_TO_OUR_UNIT", "targetUnit": "Drum", "targetQuantity": "1"}
    assert_problem(client.post(url, json=body), "requests.unknown_unit", 422)
    converted = client.post(url, json={**body, "targetUnit": "pieces", "targetQuantity": "25"})
    assert converted.status_code == 200, converted.text
    assert checks_by_line(converted.json())[1]["issues"] == []
