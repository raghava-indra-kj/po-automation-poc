"""Approved PDF samples through review, suggestion, draft save and confirmation.

Provider responses are controlled so these acceptance tests remain deterministic.
The uploaded PDFs and business values come from the shipped demo bundle.
"""

import json
from datetime import UTC, date, datetime
from decimal import Decimal
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

import pytest
from test_delivery_plan_suggestions_api import prompt_context
from test_po_ai_pipeline import sample_po
from test_po_review_api import application as review_application
from test_po_review_api import create_request
from test_resolutions_api import resolved

import po_automation.features.delivery_plans.service as planning_module
from po_automation.features.demo.catalog import _CATALOG
from po_automation.features.demo.sample_pdfs import generate_archive

ROOT = Path(__file__).resolve().parents[2]
application = review_application
FIXTURES = json.loads((ROOT / "backend/src/po_automation/features/demo/sample-orders.json").read_text(encoding="utf-8"))
ORDERS = {order["id"]: order for order in FIXTURES["orders"]}


@pytest.mark.parametrize("number", ["01", "02", "04", "05", "07", "11", "13", "14"])
def test_approved_demo_pdf_review_and_planning(application, monkeypatch, number):
    client, _, _, ai = application

    class DemoDateTime:
        @staticmethod
        def now(tz):
            return datetime(2026, 11, 7, 6, tzinfo=UTC).astimezone(tz)

    monkeypatch.setattr(planning_module, "datetime", DemoDateTime)
    for product in _CATALOG:
        response = client.post("/api/v1/products", json=product.model_dump(mode="json"))
        assert response.status_code == 201, response.text
    original = ORDERS[number]
    order = ORDERS.get(original.get("base"), {}) | original
    buyer = FIXTURES["buyers"][order["buyer"]]
    po = sample_po()
    po.update(
        poNumber=f"DEMO-{number}",
        poDate=FIXTURES["poDate"],
        buyer={"name": buyer["name"], "address": buyer["address"], "gstin": buyer["gstin"]},
        shipTo={"name": buyer["shipTo"], "address": buyer["address"]},
        requestedDeliveryDate=order["deliveryDate"],
        deliveryInstructions=order["instructions"],
        items=[
            {
                "lineNumber": index,
                "productCode": item["sku"],
                "description": FIXTURES["products"][item["sku"]]["name"],
                "hsnCode": None,
                "quantity": str(item["qty"]),
                "uom": item.get("unit", FIXTURES["products"][item["sku"]]["unit"]),
                "packSize": FIXTURES["products"][item["sku"]]["size"],
                "unitPrice": str(Decimal(item["pricePaise"]) / 100),
                "taxRate": "18",
                "lineAmount": str(Decimal(item["qty"]) * item["pricePaise"] / 100),
            }
            for index, item in enumerate(order["lines"], 1)
        ],
    )
    with ZipFile(BytesIO(generate_archive(date(2026, 11, 9)))) as bundle:
        name = next(name for name in bundle.namelist() if f"/PO-{number}_" in name)
        request_id, _ = create_request(application, filename=Path(name).name, document=bundle.read(name), data=po)
    url = f"/api/v1/requests/{request_id}"
    assert client.get(url).json()["po"]["buyer"]["gstin"] == buyer["gstin"]
    if number in {"11", "13", "14"}:
        assert client.post(f"{url}/accept").status_code == 422
    if number == "11":
        resolved(client, request_id, 1, issue="PRICE_MISMATCH", action="USE_OUR_PRICE")
    if number in {"13", "14"}:
        for index, _item in enumerate(order["lines"], 1):
            details = client.get(url).json()
            check = next(check for check in details["lineChecks"] if check["lineNumber"] == index)
            resolved(
                client,
                request_id,
                index,
                issue="UNIT_MISMATCH",
                action="CONFIRM_CONVERSION",
                conversion=check["unitConversion"],
            )
    accepted = client.post(f"{url}/accept")
    assert accepted.status_code == 200, accepted.text
    planning_url = f"/api/v1/purchase-orders/{accepted.json()['purchaseOrderId']}/delivery-plan"
    before = client.get(planning_url).json()
    assert before["plan"] is None
    if "deliveries" not in order["plan"]:
        ai.responses.append({"status": "needs_clarification", "issues": [order["plan"]["reason"]]})
    else:
        ai.responses.append(
            {
                "status": "ready",
                "splitReason": order["plan"]["reason"],
                "deliveries": [
                    {
                        "plannedDeliveryDate": row["date"],
                        "notes": None,
                        "items": [
                            {"purchaseOrderItemId": line["id"], "quantity": str(quantity)}
                            for line, quantity in zip(before["lines"], row["quantities"], strict=True)
                            if quantity
                        ],
                    }
                    for row in order["plan"]["deliveries"]
                ],
            }
        )
    proposal = client.post(f"{planning_url}/suggestion")
    assert proposal.status_code == 200, proposal.text
    assert client.get(planning_url).json() == before
    context = prompt_context(ai)
    assert context["deliveryInstructions"] == order["instructions"]
    for line, item in zip(context["lines"], order["lines"], strict=True):
        product = FIXTURES["products"][item["sku"]]
        factor = product["perShipper"] if item.get("unit") in {"CS", "BAG"} else 1
        assert Decimal(line["quantity"]) == item["qty"] * factor
        assert line["standardUnit"] == product["unit"]
        if item.get("unit"):
            assert Decimal(line["conversion"]["factor"]) == factor
    result = proposal.json()
    if number in {"07", "11"}:
        assert result["status"] == "needs_clarification"
        assert "deliveries" not in result
        return
    assert result["status"] == "ready"
    assert len(result["deliveries"]) == len(order["plan"]["deliveries"])
    for actual, expected in zip(result["deliveries"], order["plan"]["deliveries"], strict=True):
        assert actual["plannedDeliveryDate"] == expected["date"]
        by_id = {item["purchaseOrderItemId"]: Decimal(item["quantity"]) for item in actual["items"]}
        assert [by_id.get(line["id"], Decimal(0)) for line in before["lines"]] == expected["quantities"]
    if number == "01":
        assert "09:00 to 12:00" in result["deliveries"][0]["notes"]
    body = {"deliveries": result["deliveries"], "splitReason": result["splitReason"]}
    saved = client.put(planning_url, json=body)
    assert saved.status_code == 200, saved.text
    assert client.get(planning_url).json() == saved.json()
    confirmed = client.post(f"{planning_url}/confirm", json={**body, "revision": saved.json()["plan"]["revision"]})
    assert confirmed.status_code == 200, confirmed.text
    assert confirmed.json()["plan"]["status"] == "CONFIRMED"
    assert client.get(planning_url).json() == confirmed.json()
