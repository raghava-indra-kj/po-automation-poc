"""The five demo PDFs through review, resolution, acceptance, suggestion, draft save and confirmation.

Each PO is read as the AI would read its PDF, so the line checks raise exactly the flags the sample data
promises. Provider responses are controlled so these acceptance tests remain deterministic.
"""

from datetime import UTC, date, datetime
from decimal import Decimal
from io import BytesIO
from zipfile import ZipFile

import pytest
from test_delivery_plan_suggestions_api import prompt_context
from test_po_ai_pipeline import sample_po
from test_po_review_api import application as review_application
from test_po_review_api import create_request
from test_resolutions_api import resolved

import po_automation.features.delivery_plans.service as planning_module
from po_automation.features.demo.catalog import _CATALOG
from po_automation.features.demo.sample_pdfs import accepted_lines, file_name, generate_archive, purchase_orders

application = review_application
REFERENCE = date(2026, 11, 9)
DATA, ORDERS_LIST = purchase_orders(REFERENCE)
ORDERS = {order["id"]: order for order in ORDERS_LIST}
REVIEW_ITEM_FIELDS = ("lineNumber", "productCode", "description", "hsnCode", "quantity", "uom", "unitPrice", "taxRate")


def extracted(order: dict) -> dict:
    """What the AI reads from the PDF: the printed values, blanks included."""
    buyer = DATA["buyers"][order["buyer"]]
    ship_to = order.get("shipTo", {"name": buyer["shipTo"], "address": buyer["address"]})
    items = []
    for number, row in enumerate(order["lines"], 1):
        product = DATA["products"].get(row["sku"] or "", {})
        price = None if row["pricePaise"] is None else Decimal(row["pricePaise"]) / 100
        rate = row.get("taxRate", DATA["taxRate"])
        items.append(
            {
                "lineNumber": number,
                "productCode": row.get("code", row["sku"]),
                "description": row.get("name", product.get("name")),
                "hsnCode": None,
                "quantity": str(row["qty"]),
                "uom": row.get("unit", product.get("unit")) or None,
                "unitPrice": None if price is None else str(price),
                "taxRate": None if rate is None else str(rate),
                "lineAmount": None if price is None else str(price * row["qty"]),
            }
        )
    po = sample_po()
    po.update(
        poNumber=None if "poNumber" in order.get("omit", []) else f"PO-{REFERENCE:%Y%m%d}-{order['id']}",
        poDate=DATA["poDate"],
        buyer={"name": buyer["name"], "address": buyer["address"], "gstin": order.get("gstin", buyer["gstin"])},
        shipTo=ship_to,
        requestedDeliveryDate=order["deliveryDate"],
        deliveryInstructions=order["instructions"],
        items=items,
    )
    return po


def add_unit_rule(client, product_id: int, sku: str, unit: str, factor: int) -> None:
    """What the review screen's Add rule does: save the product with one more alternate unit."""
    product = next(product for product in _CATALOG if product.sku == sku).model_dump(mode="json")
    product["unitConversions"].append({"alternateUnit": unit, "factor": str(factor)})
    response = client.put(f"/api/v1/products/{product_id}", json=product)
    assert response.status_code == 200, response.text


def add_catalog(client) -> dict[str, int]:
    ids = {}
    for product in _CATALOG:
        response = client.post("/api/v1/products", json=product.model_dump(mode="json"))
        assert response.status_code == 201, response.text
        ids[product.sku] = response.json()["id"]
    return ids


def upload(application, order: dict) -> int:
    with ZipFile(BytesIO(generate_archive(REFERENCE))) as bundle:
        name = file_name(DATA, order)
        request_id, _ = create_request(application, filename=name, document=bundle.read(name), data=extracted(order))
    return request_id


def checks(client, request_id: int) -> dict[int, dict]:
    details = client.get(f"/api/v1/requests/{request_id}").json()
    return {check["lineNumber"]: check for check in details["lineChecks"]}


def edit_line(client, request_id: int, line_number: int, changes: dict) -> None:
    items = client.get(f"/api/v1/requests/{request_id}").json()["po"]["items"]
    body = [
        {field: item[field] for field in REVIEW_ITEM_FIELDS} | (changes if item["lineNumber"] == line_number else {})
        for item in items
    ]
    response = client.patch(f"/api/v1/requests/{request_id}", json={"items": body})
    assert response.status_code == 200, response.text


def review(client, request_id: int, order: dict, product_ids: dict[str, int]) -> None:
    """Check every printed line raises its promised flags, then resolve them as the guide says."""
    found = checks(client, request_id)
    assert {number: found[number]["issues"] for number in found} == {
        number: row["flags"] for number, row in enumerate(order["lines"], 1)
    }
    if order.get("edits"):
        assert client.patch(f"/api/v1/requests/{request_id}", json=order["edits"]).status_code == 200
    for number, row in enumerate(order["lines"], 1):
        for step in row["resolve"]:
            if "edit" in step:
                edit_line(client, request_id, number, step["edit"])
                continue
            if "addRule" in step:
                sku = row["accepted"]["sku"]
                add_unit_rule(client, product_ids[sku], sku, step["addRule"]["unit"], step["addRule"]["factor"])
                continue
            body = {"issue": step["issue"], "action": step["action"]}
            if step.get("note"):
                body["note"] = step["note"]
            if step.get("mapTo"):
                body["productId"] = product_ids[step["mapTo"]]
            if step["action"] == "CONFIRM_CONVERSION":
                body["conversion"] = checks(client, request_id)[number]["unitConversion"]
            resolved(client, request_id, number, **body)
    remaining = checks(client, request_id)
    assert {number: [i for i in c["issues"] if i not in c["keptIssues"]] for number, c in remaining.items()} == {
        number: [] for number in remaining
    }


def test_every_order_matches_its_plan_and_the_shipment_mix():
    assert [len(order["plan"]["deliveries"]) for order in ORDERS_LIST] == [1, 2, 2, 3, 1]
    for order in ORDERS_LIST:
        assert 4 <= len(order["lines"]) <= 6
        accepted = [row["qty"] for _number, row in accepted_lines(order)]
        allocated = [
            sum(column) for column in zip(*(d["quantities"] for d in order["plan"]["deliveries"]), strict=True)
        ]
        assert allocated == accepted


@pytest.mark.parametrize("number", list(ORDERS))
def test_demo_pdf_review_acceptance_and_planning(application, monkeypatch, number):
    client, _, _, ai = application

    class DemoDateTime:
        @staticmethod
        def now(tz):
            return datetime(2026, 11, 9, 6, tzinfo=UTC).astimezone(tz)

    monkeypatch.setattr(planning_module, "datetime", DemoDateTime)
    product_ids = add_catalog(client)
    order = ORDERS[number]
    request_id = upload(application, order)
    url = f"/api/v1/requests/{request_id}"
    printed_gstin = order.get("gstin", DATA["buyers"][order["buyer"]]["gstin"])
    assert client.get(url).json()["po"]["buyer"]["gstin"] == printed_gstin
    if any(row["flags"] for row in order["lines"]):
        assert client.post(f"{url}/accept").status_code == 422
    review(client, request_id, order, product_ids)

    accepted = client.post(f"{url}/accept")
    assert accepted.status_code == 200, accepted.text
    planning_url = f"/api/v1/purchase-orders/{accepted.json()['purchaseOrderId']}/delivery-plan"
    before = client.get(planning_url).json()
    assert before["plan"] is None
    expected_lines = accepted_lines(order)
    assert [line["lineNumber"] for line in before["lines"]] == [number for number, _ in expected_lines]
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
    for line, (_number, item) in zip(context["lines"], expected_lines, strict=True):
        assert Decimal(line["quantity"]) == item["qty"]
        assert line["standardUnit"] == DATA["products"][item["sku"]]["unit"]
    result = proposal.json()
    assert result["status"] == "ready", result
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
    confirmed = client.post(f"{planning_url}/confirm", json={**body, "revision": saved.json()["plan"]["revision"]})
    assert confirmed.status_code == 200, confirmed.text
    assert confirmed.json()["plan"]["status"] == "CONFIRMED"


def upload_unlinked(application, order: dict) -> int:
    with ZipFile(BytesIO(generate_archive(REFERENCE))) as bundle:
        name = file_name(DATA, order)
        request_id, _ = create_request(
            application,
            filename=name,
            document=bundle.read(name),
            data=extracted(order),
            link_customer_master=False,
        )
    return request_id


def resolve_customer(client, request_id: int, **body) -> dict:
    response = client.post(f"/api/v1/requests/{request_id}/customer-resolutions", json=body)
    assert response.status_code == 200, response.text
    return response.json()


def test_customer_story_create_link_add_address_link_address_and_duplicate(application):
    """The demo order: create Konkan, link by GSTIN with a new address, link by hand, then a duplicate PO-01."""
    client, _, _, _ = application
    add_catalog(client)
    konkan = client.get(f"/api/v1/requests/{upload(application, ORDERS['02'])}").json()["customer"]

    # PO-04: the same GSTIN links Konkan automatically; only the Ranjangaon address is new.
    second = upload_unlinked(application, ORDERS["04"])
    details = client.get(f"/api/v1/requests/{second}").json()
    assert details["customer"]["id"] == konkan["id"]
    assert details["customerIssues"] == ["NEW_ADDRESS"]
    assert resolve_customer(client, second, issue="NEW_ADDRESS", action="ADD_ADDRESS")["customerIssues"] == []
    addresses = client.get(f"/api/v1/customer-master/{konkan['id']}").json()["addresses"]
    assert len(addresses) == 2

    # PO-05: a mistyped GSTIN never links by email or name; the reviewer links the customer and the address.
    third = upload_unlinked(application, ORDERS["05"])
    details = client.get(f"/api/v1/requests/{third}").json()
    assert details["customer"] is None
    assert details["customerIssues"] == ["NEW_CUSTOMER"]
    linked = resolve_customer(client, third, issue="NEW_CUSTOMER", action="LINK_CUSTOMER", customerId=konkan["id"])
    assert linked["customerIssues"] == ["NEW_ADDRESS"]
    ranjangaon = next(address for address in addresses if "Ranjangaon" in address["address"])
    linked = resolve_customer(client, third, issue="NEW_ADDRESS", action="LINK_ADDRESS", addressId=ranjangaon["id"])
    assert linked["customerIssues"] == []
    assert linked["shipToAddress"]["id"] == ranjangaon["id"]

    # Re-upload of PO-01: customer and address link automatically, and acceptance reports the duplicate.
    first = upload(application, ORDERS["01"])
    assert client.post(f"/api/v1/requests/{first}/accept").status_code == 200
    again = upload_unlinked(application, ORDERS["01"])
    details = client.get(f"/api/v1/requests/{again}").json()
    assert details["customer"]["name"] == DATA["buyers"]["deccan"]["name"]
    assert details["customerIssues"] == []
    assert all(check["issues"] == [] for check in details["lineChecks"])
    duplicate = client.post(f"/api/v1/requests/{again}/accept")
    assert duplicate.status_code == 409 and duplicate.json()["code"] == "orders.duplicate_po"
    rejected = client.post(
        f"/api/v1/requests/{again}/reject", json={"reason": "Duplicate of an order already accepted"}
    )
    assert rejected.status_code == 200, rejected.text
