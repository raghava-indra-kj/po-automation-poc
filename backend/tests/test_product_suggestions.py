"""Auto Detect proposes bounded catalog matches without changing a request."""

import json

import pytest
from test_line_checks_api import HAIR_COLOR, create_product
from test_line_checks_api import application as application
from test_line_checks_api import base_application as base_application
from test_po_ai_pipeline import sample_po
from test_po_review_api import create_request

from po_automation.features.processing.contracts import ProcessingFailure
from po_automation.infra.database.models.products import Product


def test_batch_suggestions_and_reviewed_mappings_are_applied_together(application):
    client, _factory, _app, ai = application
    first_id = create_product(client, {**HAIR_COLOR, "sku": "YDOM-430@B", "name": "YDOM-430@B module"})
    second_id = create_product(client, {**HAIR_COLOR, "sku": "YRI32ADV-224*B", "name": "YRI32ADV-224*B module"})
    data = sample_po()
    data["items"][0].update(productCode="BOP104252", description="YDOM-430@B")
    data["items"][1].update(productCode="BOP104257", description="YRI32ADV-224*B")
    request_id, _ = create_request(application, data=data)
    before = client.get(f"/api/v1/requests/{request_id}").json()
    ai.responses.append({"matches": [{"lineNumber": 2, "productId": None}, {"lineNumber": 1, "productId": first_id}]})
    response = client.post(f"/api/v1/requests/{request_id}/product-suggestions")
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    result = response.json()["lines"]
    assert [line["product"]["id"] if line["product"] else None for line in result] == [first_id, None]
    payload = json.loads(ai.calls[-1][1])
    assert set(payload) == {"purchaseOrderLines", "productMaster"}
    assert payload["purchaseOrderLines"][0] == {
        "lineNumber": 1,
        "productCode": "BOP104252",
        "description": "YDOM-430@B",
    }
    assert client.get(f"/api/v1/requests/{request_id}").json() == before
    matches = [
        {
            "lineNumber": line["lineNumber"],
            "productId": product_id,
            "expectedProductCode": line["productCode"],
            "expectedDescription": line["description"],
            "expectedProductSku": sku,
            "expectedProductName": name,
        }
        for line, product_id, sku, name in zip(
            result,
            (first_id, second_id),
            ("YDOM-430@B", "YRI32ADV-224*B"),
            ("YDOM-430@B module", "YRI32ADV-224*B module"),
            strict=True,
        )
    ]
    # A stale second selection rolls back the entire batch.
    stale = [{**matches[0]}, {**matches[1], "expectedProductName": "Outdated"}]
    response = client.post(f"/api/v1/requests/{request_id}/product-matches", json={"matches": stale})
    assert response.status_code == 409
    assert client.get(f"/api/v1/requests/{request_id}").json() == before
    response = client.post(f"/api/v1/requests/{request_id}/product-matches", json={"matches": matches})
    assert response.status_code == 200, response.text
    updated = response.json()
    assert [line["productCode"] for line in updated["po"]["items"]] == ["YDOM-430@B", "YRI32ADV-224*B"]
    assert [entry["action"] for entry in updated["resolutions"]] == ["MAP_PRODUCT", "MAP_PRODUCT"]
    assert all("NOT_SUPPLIED" not in check["issues"] for check in updated["lineChecks"])
    assert client.post(f"/api/v1/requests/{request_id}/product-matches", json={"matches": matches}).status_code == 409


@pytest.mark.parametrize(
    "answer",
    [
        {"matches": [{"lineNumber": 1, "productId": 99999}, {"lineNumber": 2, "productId": None}]},
        {"matches": [{"lineNumber": 1, "productId": None}]},
        {"matches": [{"lineNumber": 1, "productId": None}, {"lineNumber": 1, "productId": None}]},
        {"matches": [{"lineNumber": 1, "productId": "1"}, {"lineNumber": 2, "productId": None}]},
        ProcessingFailure("ai.timeout", "Timed out.", retryable=True),
    ],
)
def test_batch_invalid_ai_output_never_changes_request(application, answer):
    client, _factory, _app, ai = application
    create_product(client, HAIR_COLOR)
    data = sample_po()
    data["items"][0]["productCode"] = "UNKNOWN"
    request_id, _ = create_request(application, data=data)
    before = client.get(f"/api/v1/requests/{request_id}").json()
    ai.responses.append(answer)
    response = client.post(f"/api/v1/requests/{request_id}/product-suggestions")
    assert response.status_code == 502
    assert client.get(f"/api/v1/requests/{request_id}").json() == before


def test_model_in_description_can_be_suggested_then_explicitly_mapped(application):
    client, _factory, _app, ai = application
    product_id = create_product(client, {**HAIR_COLOR, "sku": "YRI32ADV-224*B", "name": "Relay module YRI32ADV-224*B"})
    data = sample_po()
    data["items"][1].update(productCode="BOP104257", description="YRI32ADV-224*B")
    request_id, _ = create_request(application, data=data)
    before = client.get(f"/api/v1/requests/{request_id}").json()
    ai.responses.append(
        {"matches": [{"productId": product_id, "reason": "Model YRI32ADV-224*B matches the description."}]}
    )
    response = client.post(f"/api/v1/requests/{before['reference']}/lines/2/product-suggestions")
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    assert response.json()["suggestions"][0]["sku"] == "YRI32ADV-224*B"
    payload = json.loads(ai.calls[-1][1])
    assert payload["line"]["productCode"] == "BOP104257"
    assert payload["line"]["description"] == "YRI32ADV-224*B"
    assert set(payload) == {"line", "catalog"}  # No customer/address/document export.
    assert client.get(f"/api/v1/requests/{request_id}").json() == before
    mapped = client.post(
        f"/api/v1/requests/{request_id}/lines/2/resolutions",
        json={
            "issue": "NOT_SUPPLIED",
            "action": "MAP_PRODUCT",
            "productId": product_id,
        },
    )
    assert mapped.status_code == 200
    assert mapped.json()["po"]["items"][1]["productCode"] == "YRI32ADV-224*B"


@pytest.mark.parametrize(
    "answer",
    [
        {"matches": [{"productId": 99999, "reason": "Invented product"}]},
        {"matches": [{"productId": 1, "reason": "First"}, {"productId": 1, "reason": "Duplicate"}]},
        {"matches": [{"productId": 1, "reason": " "}]},
        {"matches": [{"productId": "1", "reason": "Wrong type"}]},
        {"matches": [], "unexpected": "data"},
        {"matches": [{"productId": n, "reason": "Candidate"} for n in range(1, 5)]},
        ProcessingFailure("ai.timeout", "Timed out.", retryable=True),
    ],
)
def test_invalid_or_failed_ai_never_changes_the_request(application, answer):
    client, _factory, _app, ai = application
    create_product(client, HAIR_COLOR)
    request_id, _ = create_request(application)
    before = client.get(f"/api/v1/requests/{request_id}").json()
    ai.responses.append(answer)
    response = client.post(f"/api/v1/requests/{request_id}/lines/2/product-suggestions")
    assert response.status_code == 502
    assert response.json()["code"] == "product_suggestions.failed"
    assert client.get(f"/api/v1/requests/{request_id}").json() == before


def test_empty_catalog_missing_line_and_unconfigured_ai(application):
    client, _factory, app, ai = application
    request_id, _ = create_request(application)
    url = f"/api/v1/requests/{request_id}/lines"
    count = len(ai.calls)
    assert client.post(f"{url}/2/product-suggestions").json() == {"suggestions": []}
    assert len(ai.calls) == count
    assert client.post(f"{url}/99/product-suggestions").status_code == 404
    app.state.product_suggestion_service.client = None
    assert client.post(f"{url}/2/product-suggestions").status_code == 503


def test_ai_can_return_no_match_and_rejected_orders_are_not_sent(application):
    client, _factory, _app, ai = application
    create_product(client, HAIR_COLOR)
    request_id, _ = create_request(application)
    url = f"/api/v1/requests/{request_id}"
    ai.responses.append({"matches": []})
    assert client.post(f"{url}/lines/2/product-suggestions").json() == {"suggestions": []}
    assert client.post(f"{url}/reject", json={"reason": "Wrong order"}).status_code == 200
    count = len(ai.calls)
    assert client.post(f"{url}/lines/2/product-suggestions").status_code == 409
    assert len(ai.calls) == count


def test_large_catalog_is_not_silently_truncated(application):
    client, factory, _app, ai = application
    request_id, _ = create_request(application)
    with factory.begin() as session:
        session.add_all(
            [
                Product(sku=f"SKU-{n}", name=f"Product {n}", uom="EA", shipper_size=1, list_price=1, tax_rate=18)
                for n in range(1001)
            ]
        )
    count = len(ai.calls)
    response = client.post(f"/api/v1/requests/{request_id}/lines/2/product-suggestions")
    assert response.status_code == 422
    assert response.json()["code"] == "product_suggestions.catalog_too_large"
    assert len(ai.calls) == count
