"""Step 6 acceptance tests against the real FastAPI app and an offline relational test database."""

import json
import re
from datetime import UTC, datetime
from decimal import Decimal
from io import BytesIO
from pathlib import Path

import pytest
from document_fixtures import docx_bytes, pdf_bytes, xlsx_bytes
from fastapi.testclient import TestClient
from openpyxl import load_workbook
from processing_fixtures import processing_test_database, seed_sample_master_data
from pydantic import SecretStr
from sqlalchemy import func, select
from test_po_ai_pipeline import FakeAI, sample_po

import po_automation.app as app_module
import po_automation.features.orders.service as orders_module
import po_automation.features.po_processing.service as pipeline_module
from po_automation.config import Settings
from po_automation.features.orders.contracts import OrderDetails
from po_automation.features.orders.excel_export import build_order_excel
from po_automation.infra.database.models.documents import SourceDocument
from po_automation.infra.database.models.orders import PORequest, PORequestItem, PurchaseOrder, PurchaseOrderItem
from po_automation.infra.database.models.products import Product


@pytest.fixture
def application(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    engine, factory = processing_test_database(tmp_path / "review.sqlite")
    seed_sample_master_data(factory)
    ai = FakeAI([])

    class FakeDatabase:
        def __init__(self, _url):
            self.session_factory = factory

        def dispose(self):
            engine.dispose()

    monkeypatch.setattr(app_module, "Database", FakeDatabase)
    monkeypatch.setattr(app_module, "OpenAICompatibleJsonClient", lambda **_kw: ai)
    app = app_module.create_app(
        Settings(
            database_url=SecretStr("mysql+pymysql://fake/db"),
            processing_enabled=False,
            ai_api_key=SecretStr("secret"),
            ai_model="fake-model",
            document_storage_dir=tmp_path / "documents",
            product_image_dir=tmp_path / "product-images",
        )
    )
    with TestClient(app) as client:
        yield client, factory, app, ai


def link_customer(client, request_id: int) -> None:
    """Resolve NEW_CUSTOMER / NEW_ADDRESS the way a reviewer would, so other tests can accept the PO."""
    url = f"/api/v1/requests/{request_id}/customer-resolutions"
    details = client.get(f"/api/v1/requests/{request_id}").json()
    if not (details["po"]["buyer"]["name"] or "").strip():
        return  # Nothing to create a customer from; such tests do not accept the PO.
    if "NEW_CUSTOMER" in details["customerIssues"]:
        response = client.post(url, json={"issue": "NEW_CUSTOMER", "action": "CREATE_CUSTOMER"})
        assert response.status_code == 200, response.text
        details = response.json()
    if "NEW_ADDRESS" in details["customerIssues"]:
        if details["po"]["shipTo"]["address"]:
            response = client.post(url, json={"issue": "NEW_ADDRESS", "action": "ADD_ADDRESS"})
        else:
            # No ship-to on the PO: give the customer an address, then link it.
            customer_id = details["customer"]["id"]
            customer = client.get(f"/api/v1/customer-master/{customer_id}").json()
            body = {
                "name": customer["name"],
                "gstin": customer["gstin"],
                "contactEmail": customer["contactEmail"],
                "addresses": [*customer["addresses"], {"address": "Main warehouse"}],
            }
            saved = client.put(f"/api/v1/customer-master/{customer_id}", json=body).json()
            address_id = saved["addresses"][-1]["id"]
            response = client.post(
                url, json={"issue": "NEW_ADDRESS", "action": "LINK_ADDRESS", "addressId": address_id}
            )
        assert response.status_code == 200, response.text


def create_request(
    application, *, filename="po.pdf", document=None, data=None, extract=True, link_customer_master=True
):
    """Upload and extract a PO; by default its customer is linked so it can be accepted."""
    client, _factory, app, ai = application
    ai.responses.extend([{"classification": "PO"}])
    if extract:
        ai.responses.append(sample_po() if data is None else data)
    blob = document if document is not None else pdf_bytes()
    result = client.post("/api/v1/requests/upload", files={"file": (filename, blob)})
    assert result.status_code == 202, result.text
    document_id = result.json()["documentId"]
    assert app.state.processing_worker.run_once()  # Identify
    if extract:
        assert app.state.processing_worker.run_once()  # Extract
    with _factory() as session:
        request_id = session.scalar(select(PORequest.id).where(PORequest.source_document_id == document_id))
    if extract and link_customer_master:
        link_customer(client, request_id)
    return request_id, document_id


def assert_problem(response, code: str, status_code: int) -> None:
    assert response.status_code == status_code, response.text
    body = response.json()
    assert body["code"] == code
    assert body["status"] == status_code
    assert response.headers["content-type"].startswith("application/problem+json")


def test_excel_exports_only_the_selected_accepted_snapshot(application) -> None:
    client, factory, _app, _ai = application
    # Text-like codes are supplied products here, so the line passes its checks and the PO can be accepted.
    product = {
        "sku": "000123",
        "name": "Formula",
        "uom": "pieces",
        "shipperSize": 1,
        "listPrice": "245",
        "taxRate": "18",
    }
    assert client.post("/api/v1/products", json=product).status_code == 201
    data = sample_po()
    data["items"][0].update(
        productCode="000123",
        hsnCode="003505",
        description="=SUM(1,2)",
        sourceLineNumber="1.10",
        notes="Include test certificate",
    )
    request_id, _ = create_request(application, data=data)
    draft_items = client.get(f"/api/v1/requests/{request_id}").json()["po"]["items"]
    assert draft_items[0]["sourceLineNumber"] == "1.10"
    assert draft_items[0]["notes"] == "Include test certificate"
    draft_items[0]["notes"] = "Include test certificate\nPack separately"
    assert client.patch(f"/api/v1/requests/{request_id}", json={"items": draft_items}).status_code == 200
    corrected = client.patch(
        f"/api/v1/requests/{request_id}",
        json={
            "poNumber": "PO/2026:001",
            "notes": "Reviewed ✓\nSpecial delivery",
            "requestedDeliveryDate": "2026-10-20",
            "deliveryInstructions": "Receiving bay\nCall first",
            "paymentTerms": "Net 30 days",
        },
    )
    assert corrected.status_code == 200
    order_id = client.post(f"/api/v1/requests/{request_id}/accept").json()["purchaseOrderId"]
    other_request, _ = create_request(application)
    client.post(f"/api/v1/requests/{other_request}/accept")
    with factory.begin() as session:
        session.get(PORequest, request_id).notes = "Changed draft"
    before = client.get(f"/api/v1/purchase-orders/{order_id}").json()
    assert before["po"]["items"][0]["sourceLineNumber"] == "1.10"
    assert before["po"]["items"][0]["notes"] == "Include test certificate\nPack separately"
    assert before["po"]["items"][1]["notes"] is None
    response = client.get(f"/api/v1/purchase-orders/{order_id}/export/excel")
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    assert response.headers["content-disposition"] == 'attachment; filename="Purchase-Order-PO_2026_001.xlsx"'
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["x-content-type-options"] == "nosniff"
    with BytesIO(response.content) as file:
        workbook = load_workbook(file)
        assert workbook.sheetnames == ["Order Details", "Line Items"]
        fields = {row[0].value: row[1] for row in workbook["Order Details"].iter_rows() if row[1].value is not None}
        assert fields["PO Number"].value == "PO/2026:001"
        assert fields["PO Date"].value.date().isoformat() == before["po"]["poDate"]
        assert fields["Delivery Date"].value.date().isoformat() == "2026-10-20"
        assert fields["Notes"].value == "Reviewed ✓\nSpecial delivery"
        assert fields["Delivery Instructions"].value == "Receiving bay\nCall first"
        assert fields["Payment Terms"].value == "Net 30 days"
        assert fields["Customer Name"].value == "Demo Salons"
        assert fields["Grand Total (INR)"].value == 8997.5  # Calculated from the lines at acceptance.
        assert workbook["Order Details"]["B9"].value is None  # Optional Customer GSTIN remains empty.
        items = workbook["Line Items"]
        assert items.max_row == 3  # Only this order's two lines, not the other order.
        assert items["B2"].value == "000123" and items["B2"].data_type == "s"
        assert items["D2"].value == "003505" and items["D2"].data_type == "s"
        assert items["C2"].value == "=SUM(1,2)" and items["C2"].data_type == "s"
        assert items["E2"].value == 25
        assert items["G2"].value == 245
        assert items["H2"].value == 18
        assert items["H2"].number_format == '0.####"%"'
        assert items["J2"].value == "1.10" and items["J2"].data_type == "s"
        assert items["K2"].value == "Include test certificate\nPack separately"
        assert items.freeze_panes == "A2" and items.auto_filter.ref == "A1:K3"
        workbook.close()
    assert client.get(f"/api/v1/purchase-orders/{order_id}").json() == before


def test_excel_export_handles_long_content_and_full_item_capacity() -> None:
    data = sample_po()
    data["notes"] = "Multiline résumé ✓\n" * 400
    first = data["items"][0]
    data["items"] = [{**first, "lineNumber": line} for line in range(1, 501)]
    data["items"][0]["description"] = "Long product description " * 400
    data["items"][0]["unitPrice"] = "12345678901234.1234"
    now = datetime(2026, 10, 12, 10, tzinfo=UTC)
    order = OrderDetails.model_validate(
        {
            "id": 1,
            "sourceRequestId": 1,
            "sourceRequestReference": "REQ-222222222222",
            "po": data,
            "acceptedAt": now,
            "createdAt": now,
            "updatedAt": now,
        }
    )
    workbook = load_workbook(BytesIO(build_order_excel(order)))
    assert workbook["Line Items"].max_row == 501
    assert workbook["Line Items"]["C2"].value == data["items"][0]["description"].strip()
    assert workbook["Line Items"]["G2"].value == "12345678901234.1234"
    assert workbook["Line Items"]["G2"].data_type == "s"
    assert workbook["Line Items"]["A501"].value == 500
    fields = {row[0].value: row[1].value for row in workbook["Order Details"].iter_rows()}
    assert fields["Notes"] == data["notes"].strip()
    workbook.close()


def test_excel_export_unknown_and_invalid_order_remain_api_errors(application) -> None:
    client, _factory, _app, _ai = application
    assert_problem(client.get("/api/v1/purchase-orders/999/export/excel"), "orders.not_found", 404)
    assert client.get("/api/v1/purchase-orders/0/export/excel").status_code == 422
    assert client.get("/api/v1/purchase-orders/invalid/export/excel").status_code == 422


def test_random_reference_is_stable_across_review_acceptance_and_document_links(application) -> None:
    client, _factory, _app, _ai = application
    request_id, document_id = create_request(application)
    reference = client.get(f"/api/v1/requests/{request_id}").json()["reference"]
    assert re.fullmatch(r"REQ-[2-9A-HJ-NP-Z]{12}", reference)
    details = client.get(f"/api/v1/requests/{reference}")
    assert details.status_code == 200
    assert details.json()["id"] == request_id
    assert client.get("/api/v1/requests", params={"search": reference}).json()["items"][0]["reference"] == reference
    assert client.patch(f"/api/v1/requests/{reference}", json={"reference": "REQ-222222222222"}).status_code == 422
    assert client.get(f"/api/v1/documents/{document_id}/status").json()["requestReference"] == reference
    assert client.get(f"/api/v1/requests/{reference}/document").status_code == 200
    corrected = client.patch(f"/api/v1/requests/{reference}", json={"notes": "Reviewed by reference"})
    assert corrected.status_code == 200
    assert corrected.json()["reference"] == reference
    accepted = client.post(f"/api/v1/requests/{reference}/accept")
    assert accepted.status_code == 200
    order_id = accepted.json()["purchaseOrderId"]
    assert client.get(f"/api/v1/purchase-orders/{order_id}").json()["sourceRequestReference"] == reference
    assert client.post(f"/api/v1/requests/{reference}/accept").json()["purchaseOrderId"] == order_id


def test_reference_collision_retries_without_losing_classification(application, monkeypatch) -> None:
    client, _factory, _app, _ai = application
    first_id, _ = create_request(application)
    first_reference = client.get(f"/api/v1/requests/{first_id}").json()["reference"]
    second_reference = "REQ-222222222222" if first_reference != "REQ-222222222222" else "REQ-333333333333"
    candidates = iter([first_reference, second_reference])
    monkeypatch.setattr(pipeline_module, "generate_request_reference", lambda: next(candidates))
    second_id, _ = create_request(application)
    details = client.get(f"/api/v1/requests/{second_id}").json()
    assert details["reference"] == second_reference
    assert details["status"] == "PENDING_REVIEW"
    assert client.get("/api/v1/requests").json()["total"] == 2


def test_rejection_and_unknown_request_references(application) -> None:
    client, _factory, _app, _ai = application
    request_id, _ = create_request(application)
    reference = client.get(f"/api/v1/requests/{request_id}").json()["reference"]
    rejected = client.post(f"/api/v1/requests/{reference}/reject", json={"reason": "Duplicate document"})
    assert rejected.status_code == 200
    assert client.get(f"/api/v1/requests/{reference}").json()["status"] == "REJECTED"
    assert client.get("/api/v1/requests/REQ-222222222222").status_code == 404
    assert client.get("/api/v1/requests/REQ-invalid").status_code == 422


def test_request_listing_only_contains_identified_pos(application) -> None:
    client, factory, app, ai = application
    assert client.get("/api/v1/requests").json() == {
        "items": [],
        "page": 1,
        "pageSize": 20,
        "total": 0,
        "totalPages": 0,
    }
    ai.responses.append({"classification": "NOT_PO"})
    r = client.post("/api/v1/requests/upload", files={"file": ("not-po.pdf", pdf_bytes())})
    assert r.status_code == 202
    ignored_doc_id = r.json()["documentId"]
    assert client.get("/api/v1/requests").json()["total"] == 0
    assert app.state.processing_worker.run_once()
    with factory() as session:
        doc = session.get(SourceDocument, ignored_doc_id)
        assert doc.classification == "NOT_PO"
        assert doc.storage_key is None
    assert client.get("/api/v1/requests").json()["total"] == 0
    request_id, _ = create_request(application)
    listing = client.get("/api/v1/requests").json()
    assert listing["total"] == 1
    assert listing["items"][0]["id"] == request_id
    assert listing["items"][0]["itemCount"] == 2
    assert listing["items"][0]["source"] == "UPLOAD"
    assert listing["items"][0]["status"] == "PENDING_REVIEW"
    assert listing["items"][0]["poNumber"] == "D-2026-110"


def test_request_details_include_fixed_schema_items_and_extraction_status(application) -> None:
    client, _factory, _app, _ai = application
    request_id, document_id = create_request(application)
    response = client.get(f"/api/v1/requests/{request_id}")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["document"]["id"] == document_id
    assert body["document"]["originalFilename"] == "po.pdf"
    assert body["senderEmail"] is None
    assert body["emailSubject"] is None
    assert body["po"]["poNumber"] == "D-2026-110"
    assert body["po"]["buyer"]["name"] == "Demo Salons"
    assert body["po"]["supplier"]["name"] == "Color Labs"
    assert len(body["po"]["items"]) == 2
    assert body["po"]["items"][0]["lineNumber"] == 1
    assert body["po"]["items"][0]["quantity"] == "25.000"
    assert body["extraction"]["status"] == "SUCCEEDED"
    assert body["extraction"]["attemptCount"] == 1
    assert body["purchaseOrderId"] is None
    assert body["createdAt"].endswith("Z")
    assert "storageKey" not in response.text


@pytest.mark.parametrize("currency", ["USD", "INR", None])
def test_currency_cannot_be_changed_through_review_api(application, currency) -> None:
    client, _factory, _app, _ai = application
    request_id, _ = create_request(application)
    response = client.patch(f"/api/v1/requests/{request_id}", json={"currency": currency})
    assert response.status_code == 422
    assert client.get(f"/api/v1/requests/{request_id}").json()["po"]["currency"] == "INR"


def test_inr_is_fixed_through_processing_review_and_acceptance(application) -> None:
    client, _factory, app, ai = application
    request_id, _ = create_request(application, extract=False)
    assert client.get(f"/api/v1/requests/{request_id}").json()["po"]["currency"] == "INR"
    assert client.get("/api/v1/requests").json()["items"][0]["currency"] == "INR"
    ai.responses.append(sample_po())
    assert app.state.processing_worker.run_once()
    assert client.patch(f"/api/v1/requests/{request_id}", json={"notes": "Reviewed"}).status_code == 200
    assert client.get(f"/api/v1/requests/{request_id}").json()["po"]["currency"] == "INR"
    accepted = client.post(f"/api/v1/requests/{request_id}/accept")
    assert accepted.status_code == 200, accepted.text
    order_id = accepted.json()["purchaseOrderId"]
    assert client.get(f"/api/v1/purchase-orders/{order_id}").json()["po"]["currency"] == "INR"
    assert client.get("/api/v1/purchase-orders").json()["items"][0]["currency"] == "INR"


def test_partial_header_correction_and_warning_recalculation(application) -> None:
    client, factory, _app, _ai = application
    request_id, _ = create_request(application)
    r = client.patch(
        f"/api/v1/requests/{request_id}",
        json={
            "buyer": {"name": "  New Buyer  "},
            "poDate": "2026-10-08",
        },
    )
    assert r.status_code == 200, r.text
    po = r.json()["po"]
    assert po["buyer"]["name"] == "New Buyer"
    assert po["buyer"]["address"] == "Warehouse 2"
    assert po["supplier"]["name"] == "Color Labs"
    assert po["poDate"] == "2026-10-08"
    # Totals are calculated from the lines, never patched.
    assert po["totals"]["subtotal"] == "7625.00"
    assert po["totals"]["taxAmount"] == "1372.50"
    assert po["totals"]["grandTotal"] == "8997.50"
    with factory() as session:
        assert session.get(PORequest, request_id).buyer_name == "New Buyer"


def test_replacing_items_atomically_and_clearing_optional_fields(application) -> None:
    client, factory, _app, _ai = application
    request_id, _ = create_request(application)
    changed = client.patch(
        f"/api/v1/requests/{request_id}",
        json={
            "notes": "  confirmed manual corrections  ",
            "shipTo": {"address": None},
            "items": [
                {"lineNumber": 4, "description": "Special shade", "quantity": "7.500", "unitPrice": "22.0000"},
            ],
        },
    )
    assert changed.status_code == 200, changed.text
    po = changed.json()["po"]
    assert po["notes"] == "confirmed manual corrections"
    assert po["shipTo"]["address"] is None
    assert len(po["items"]) == 1
    assert po["items"][0]["lineNumber"] == 4
    assert po["items"][0]["unitPrice"] == "22.0000"
    assert po["items"][0]["productCode"] is None
    with factory() as session:
        lines = session.scalars(select(PORequestItem).where(PORequestItem.request_id == request_id)).all()
        assert len(lines) == 1
        assert lines[0].line_number == 4


@pytest.mark.parametrize(
    "update",
    [
        {},
        {"items": None},
        {"buyer": None},
        {"items": [{"lineNumber": 1}, {"lineNumber": 1}]},
        {"items": [{"lineNumber": 0}]},
        {"items": [{"lineNumber": 1, "quantity": "not-a-number"}]},
        {"nonExistentField": "abc"},
    ],
)
def test_invalid_patch_does_not_modify_saved_data(application, update) -> None:
    client, factory, _app, _ai = application
    request_id, _ = create_request(application)
    result = client.patch(f"/api/v1/requests/{request_id}", json=update)
    assert result.status_code == 422, result.text
    with factory() as session:
        assert session.get(PORequest, request_id).po_number == "D-2026-110"
        assert session.scalar(select(func.count(PORequestItem.id))) == 2


@pytest.mark.parametrize("section", ["buyer", "supplier", "billTo", "shipTo"])
def test_address_limit_allows_500_and_rejects_501_without_losing_saved_data(application, section) -> None:
    client, _factory, _app, _ai = application
    request_id, _ = create_request(application)
    address = "a" * 500
    accepted = client.patch(f"/api/v1/requests/{request_id}", json={section: {"address": address}})
    assert accepted.status_code == 200, accepted.text
    rejected = client.patch(f"/api/v1/requests/{request_id}", json={section: {"address": address + "a"}})
    assert rejected.status_code == 422, rejected.text
    assert client.get(f"/api/v1/requests/{request_id}").json()["po"][section]["address"] == address


def test_multiline_extraction_survives_review_saving_and_acceptance(application) -> None:
    client, _factory, _app, _ai = application
    data = sample_po()
    addresses = {
        "buyer": "Warehouse 2\nPeenya Industrial Area\nBengaluru, Karnataka 560058\nIndia",
        "supplier": "Building 8, Factory Road\nMumbai, Maharashtra 400001\nIndia",
        "billTo": "Accounts Office\n12 Market Road\nBengaluru 560001",
        "shipTo": "Receiving Bay 4\nWarehouse 2, Peenya\nBengaluru 560058",
    }
    for section, address in addresses.items():
        data[section]["address"] = address
    text_fields = {
        "deliveryInstructions": "1. Deliver to receiving bay 4.\n2. Call the warehouse before arrival.",
        "paymentTerms": "- Payment within 30 days.\n- Include the PO number on the invoice.",
        "notes": "Keep the original packaging.\n\n- Include safety data sheets.\n- Do not substitute products.",
    }
    data.update(text_fields)
    description = "Hair Color 1N\n- Permanent colour\n- Professional use"
    data["items"][0]["description"] = description
    # Exercise the JSON escaping used by the model, followed by real extraction, storage and HTTP serialization.
    request_id, _ = create_request(application, data=json.loads(json.dumps(data)))

    def assert_multiline_values(po):
        for section, address in addresses.items():
            assert po[section]["address"] == address
        for field, value in text_fields.items():
            assert po[field] == value
        assert po["items"][0]["description"] == description

    extracted = client.get(f"/api/v1/requests/{request_id}")
    assert extracted.status_code == 200, extracted.text
    assert_multiline_values(extracted.json()["po"])

    addresses["shipTo"] += "\nUse the south entrance"
    text_fields["notes"] += "\n- Include the delivery receipt."
    saved = client.patch(
        f"/api/v1/requests/{request_id}",
        json={"shipTo": {"address": addresses["shipTo"]}, "notes": text_fields["notes"]},
    )
    assert saved.status_code == 200, saved.text
    assert_multiline_values(client.get(f"/api/v1/requests/{request_id}").json()["po"])

    accepted = client.post(f"/api/v1/requests/{request_id}/accept")
    assert accepted.status_code == 200, accepted.text
    order_id = accepted.json()["purchaseOrderId"]
    confirmed = client.get(f"/api/v1/purchase-orders/{order_id}")
    assert confirmed.status_code == 200, confirmed.text
    assert_multiline_values(confirmed.json()["po"])


def test_accept_creates_immutable_full_snapshot_and_items(application) -> None:
    client, factory, _app, _ai = application
    request_id, _ = create_request(application)
    corrected = client.patch(
        f"/api/v1/requests/{request_id}",
        json={
            "poNumber": "CORRECTED-123",
            "items": [
                {
                    "lineNumber": 1,
                    "productCode": "HC-1N",
                    "description": "Corrected hair color",
                    "quantity": "12.500",
                    "uom": "pieces",
                    "unitPrice": "245.0000",
                    "taxRate": "18",
                }
            ],
        },
    )
    assert corrected.status_code == 200
    kept = client.post(
        f"/api/v1/requests/{request_id}/lines/1/resolutions",
        json={"issue": "NOT_FULL_SHIPPERS", "action": "KEEP_AS_ORDERED"},
    )
    assert kept.status_code == 200, kept.text
    accepted = client.post(f"/api/v1/requests/{request_id}/accept")
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["status"] == "ACCEPTED"
    assert accepted.json()["acceptedAt"].endswith("Z")
    order_id = accepted.json()["purchaseOrderId"]
    detail = client.get(f"/api/v1/purchase-orders/{order_id}")
    assert detail.status_code == 200, detail.text
    data = detail.json()
    assert data["sourceRequestId"] == request_id
    assert data["po"]["poNumber"] == "CORRECTED-123"
    assert data["po"]["buyer"]["name"] == "Demo Salons"
    assert data["po"]["items"][0]["description"] == "Corrected hair color"
    assert data["po"]["items"][0]["quantity"] == "12.500"
    # 12.5 x 245 = 3062.50, plus 18% tax of 551.25.
    assert data["po"]["items"][0]["lineAmount"] == "3062.50"
    assert data["po"]["totals"] == {"subtotal": "3062.50", "taxAmount": "551.25", "grandTotal": "3613.75"}
    with factory() as session:
        assert session.scalar(select(func.count(PurchaseOrder.id))) == 1
        assert session.scalar(select(func.count(PurchaseOrderItem.id))) == 1
        assert session.get(PORequest, request_id).status == "ACCEPTED"
        # Deliberately mutate a source record outside the HTTP API to prove independence of the confirmed copy.
        session.get(PORequest, request_id).po_number = "SOURCE-MUTATED"
        session.commit()
    assert client.get(f"/api/v1/purchase-orders/{order_id}").json()["po"]["poNumber"] == "CORRECTED-123"
    assert client.get(f"/api/v1/requests/{request_id}").json()["purchaseOrderId"] == order_id
    assert_problem(client.patch(f"/api/v1/requests/{request_id}", json={"notes": "late"}), "requests.not_editable", 409)
    # Retrying acceptance (e.g., due to a lost HTTP response) returns the same PO.
    repeated = client.post(f"/api/v1/requests/{request_id}/accept")
    assert repeated.status_code == 200
    assert repeated.json() == accepted.json()
    assert_problem(
        client.post(f"/api/v1/requests/{request_id}/reject", json={"reason": "late"}), "requests.not_editable", 409
    )
    with factory() as session:
        assert session.scalar(select(func.count(PurchaseOrder.id))) == 1


def test_accept_links_each_order_line_to_its_checked_product_and_customer(application) -> None:
    client, factory, _app, _ai = application
    request_id, _ = create_request(application)
    accepted = client.post(f"/api/v1/requests/{request_id}/accept")
    assert accepted.status_code == 200, accepted.text
    order_id = accepted.json()["purchaseOrderId"]
    with factory() as session:
        request = session.get(PORequest, request_id)
        order = session.get(PurchaseOrder, order_id)
        assert (order.customer_id, order.ship_to_address_id) == (request.customer_id, request.ship_to_address_id)
        items = session.scalars(select(PurchaseOrderItem).where(PurchaseOrderItem.purchase_order_id == order_id))
        products = {item.line_number: session.get(Product, item.product_id).sku for item in items}
    assert products == {1: "HC-1N", 2: "DEV-20"}


def test_missing_business_fields_block_accept_until_corrected(application) -> None:
    client, factory, _app, _ai = application
    request_id, _ = create_request(application)
    assert (
        client.patch(
            f"/api/v1/requests/{request_id}",
            json={
                "poNumber": None,
                "buyer": {"name": " "},
                "items": [{"lineNumber": 1, "productCode": "HC-1N", "quantity": -2, "unitPrice": "245"}],
            },
        ).status_code
        == 200
    )
    detail = client.get(f"/api/v1/requests/{request_id}").json()
    warned = {w["field"] for w in detail["extractionWarnings"]}
    assert {"poNumber", "buyer.name", "items[0].description", "items[0].quantity"}.issubset(warned)
    assert_problem(client.post(f"/api/v1/requests/{request_id}/accept"), "requests.invalid_po", 422)
    with factory() as session:
        assert session.scalar(select(func.count(PurchaseOrder.id))) == 0
        assert session.get(PORequest, request_id).status == "PENDING_REVIEW"
    corrected = client.patch(
        f"/api/v1/requests/{request_id}",
        json={
            "poNumber": "VALID-1",
            "buyer": {"name": "Restored buyer"},
            "items": [
                {
                    "lineNumber": 1,
                    "productCode": "HC-1N",
                    "description": "Product",
                    "quantity": "5.000",
                    "uom": "pieces",
                    "unitPrice": "245",
                    "taxRate": "18",
                }
            ],
        },
    )
    assert corrected.status_code == 200
    assert client.post(f"/api/v1/requests/{request_id}/accept").status_code == 200


def test_acceptance_rolls_back_header_if_item_insertion_fails(application, monkeypatch: pytest.MonkeyPatch) -> None:
    client, factory, _app, _ai = application
    request_id, _ = create_request(application)

    def fail_item(**_kwargs):
        raise RuntimeError("synthetic unexpected item write failure")

    with monkeypatch.context() as isolated:
        isolated.setattr(orders_module, "PurchaseOrderItem", fail_item)
        result = client.post(f"/api/v1/requests/{request_id}/accept")
        assert result.status_code == 500
        assert "synthetic" not in result.text
    with factory() as session:
        assert session.scalar(select(func.count(PurchaseOrder.id))) == 0
        assert session.scalar(select(func.count(PurchaseOrderItem.id))) == 0
        assert session.get(PORequest, request_id).status == "PENDING_REVIEW"
    assert client.post(f"/api/v1/requests/{request_id}/accept").status_code == 200


def test_reject_requires_reason_and_prevents_acceptance(application) -> None:
    client, factory, _app, _ai = application
    request_id, _ = create_request(application)
    assert client.post(f"/api/v1/requests/{request_id}/reject", json={"reason": "   "}).status_code == 422
    result = client.post(f"/api/v1/requests/{request_id}/reject", json={"reason": "  Not an order we can accept. "})
    assert result.status_code == 200, result.text
    assert result.json()["rejectionReason"] == "Not an order we can accept."
    detail = client.get(f"/api/v1/requests/{request_id}").json()
    assert detail["status"] == "REJECTED"
    assert detail["reviewedAt"].endswith("Z")
    assert_problem(client.post(f"/api/v1/requests/{request_id}/accept"), "requests.not_editable", 409)
    with factory() as session:
        assert session.scalar(select(func.count(PurchaseOrder.id))) == 0
    assert client.get("/api/v1/requests?status=REJECTED").json()["total"] == 1


def test_cannot_change_request_while_identified_but_extraction_pending(application) -> None:
    client, _factory, _app, _ai = application
    request_id, _ = create_request(application, extract=False)
    detail = client.get(f"/api/v1/requests/{request_id}")
    assert detail.status_code == 200
    assert detail.json()["status"] == "PROCESSING"
    assert detail.json()["po"]["poNumber"] is None
    assert_problem(
        client.patch(f"/api/v1/requests/{request_id}", json={"poNumber": "ABC"}), "requests.not_editable", 409
    )
    assert_problem(client.post(f"/api/v1/requests/{request_id}/accept"), "requests.not_editable", 409)


@pytest.mark.parametrize("with_terms", [True, False])
def test_order_list_includes_accepted_delivery_and_terms(application, with_terms) -> None:
    client, factory, _app, _ai = application
    data = sample_po()
    data["requestedDeliveryDate"] = "2026-10-15" if with_terms else None
    data["paymentTerms"] = "Net 30 days" if with_terms else None
    data["shipTo"]["name"] = "Warehouse Two" if with_terms else None
    request_id, _ = create_request(application, data=data)
    requests = client.get("/api/v1/requests").json()["items"]
    assert requests[0]["requestedDeliveryDate"] == data["requestedDeliveryDate"]
    accepted = client.post(f"/api/v1/requests/{request_id}/accept")
    assert accepted.status_code == 200, accepted.text
    order_id = accepted.json()["purchaseOrderId"]

    # The list must read the accepted order, not subsequent changes to its source request.
    with factory.begin() as session:
        source = session.get(PORequest, request_id)
        source.requested_delivery_date = None
        source.payment_terms = "Changed source terms"
        source.ship_to_name = "Changed source destination"

    response = client.get("/api/v1/purchase-orders")
    assert response.status_code == 200, response.text
    summary = response.json()["items"][0]
    assert summary["id"] == order_id
    assert summary["requestedDeliveryDate"] == data["requestedDeliveryDate"]
    assert summary["paymentTerms"] == data["paymentTerms"]
    assert summary["shipToName"] == data["shipTo"]["name"]
    assert summary["itemCount"] == 2


def test_order_list_uses_record_creation_date_for_default_sorting(application) -> None:
    client, factory, _app, _ai = application
    ids = []
    for index in range(3):
        data = sample_po()
        data["poNumber"] = f"CREATED-{index}"
        request_id, _ = create_request(application, data=data)
        response = client.post(f"/api/v1/requests/{request_id}/accept")
        assert response.status_code == 200, response.text
        ids.append(response.json()["purchaseOrderId"])

    # Make creation, acceptance, and document dates distinct to catch the wrong default column.
    with factory.begin() as session:
        for index, order_id in enumerate(ids):
            order = session.get(PurchaseOrder, order_id)
            order.created_at = datetime(2026, 10, 10 + index, 10, tzinfo=UTC)
            order.accepted_at = datetime(2026, 10, 20 - index, 10, tzinfo=UTC)

    response = client.get("/api/v1/purchase-orders?pageSize=1")
    assert response.status_code == 200, response.text
    newest = response.json()["items"][0]
    assert newest["id"] == ids[2]
    assert newest["createdAt"] == "2026-10-12T10:00:00Z"
    assert newest["poDate"] != "2026-10-12"
    assert newest["acceptedAt"] != newest["createdAt"]
    assert client.get("/api/v1/purchase-orders?pageSize=1&page=2").json()["items"][0]["id"] == ids[1]
    ascending = client.get("/api/v1/purchase-orders?sortBy=createdAt&sortDirection=asc").json()
    assert [row["id"] for row in ascending["items"]] == ids


@pytest.mark.parametrize(
    "route,sort_by",
    [
        ("purchase-orders", field)
        for field in [
            "poNumber",
            "buyerName",
            "supplierName",
            "poDate",
            "createdAt",
            "requestedDeliveryDate",
            "itemCount",
            "grandTotal",
        ]
    ]
    + [
        ("requests", field)
        for field in [
            "poNumber",
            "buyerName",
            "supplierName",
            "source",
            "receivedAt",
            "poDate",
            "grandTotal",
            "status",
            "requestedDeliveryDate",
        ]
    ],
)
def test_list_sorting_precedes_pagination_and_keeps_missing_values_last(application, route, sort_by) -> None:
    client, _factory, _app, _ai = application
    for index, (number, amount, delivery) in enumerate(
        [
            ("C", "100.00", None),
            ("A", "9.00", "2026-10-12"),
            ("B", "20.00", "2026-10-10"),
        ]
    ):
        data = sample_po()
        data["poNumber"] = number
        data["buyer"]["name"] = number + " customer"
        data["supplier"]["name"] = number + " supplier"
        data["poDate"] = f"2026-10-{9 - index:02d}"
        data["requestedDeliveryDate"] = delivery
        data["totals"]["grandTotal"] = amount
        if index == 1:
            data["items"] = data["items"][:1]
        if index == 2:
            data["items"].append({**data["items"][0], "lineNumber": 3})
        request_id, _ = create_request(application, data=data)
        accepted = client.post(f"/api/v1/requests/{request_id}/accept")
        assert accepted.status_code == 200, accepted.text

    all_rows = client.get(f"/api/v1/{route}").json()["items"]
    present = sorted([row for row in all_rows if row[sort_by] is not None], key=lambda row: row["id"])
    missing = sorted([row for row in all_rows if row[sort_by] is None], key=lambda row: row["id"])
    for direction in ["asc", "desc"]:
        expected = (
            sorted(
                present,
                key=lambda row: Decimal(row[sort_by]) if sort_by == "grandTotal" else row[sort_by],
                reverse=direction == "desc",
            )
            + missing
        )
        actual = []
        for page in range(1, 4):
            response = client.get(f"/api/v1/{route}?sortBy={sort_by}&sortDirection={direction}&pageSize=1&page={page}")
            assert response.status_code == 200, response.text
            actual.extend(response.json()["items"])
        assert [row["id"] for row in actual] == [row["id"] for row in expected]


def test_lists_pagination_search_filter_and_stable_page_boundaries(application) -> None:
    client, _factory, _app, _ai = application
    first, _ = create_request(application)
    second_data = sample_po()
    second_data["poNumber"] = "WAVE-102"
    second_data["buyer"]["name"] = "Another buyer"
    second, _ = create_request(application, data=second_data)
    third_data = sample_po()
    third_data["poNumber"] = "PERCENT%101"
    third, _ = create_request(application, data=third_data)
    first_page = client.get("/api/v1/requests?page=1&pageSize=2").json()
    next_page = client.get("/api/v1/requests?page=2&pageSize=2").json()
    assert first_page["total"] == 3
    assert first_page["totalPages"] == 2
    assert len(first_page["items"]) == 2
    assert len(next_page["items"]) == 1
    assert {i["id"] for i in first_page["items"] + next_page["items"]} == {first, second, third}
    assert client.get("/api/v1/requests?search=wave").json()["items"][0]["id"] == second
    assert client.get("/api/v1/requests?search=%25").json()["items"][0]["id"] == third
    assert client.get("/api/v1/requests?search=nonexistent").json()["total"] == 0
    assert client.get("/api/v1/requests?source=EMAIL").json()["total"] == 0
    assert client.get("/api/v1/requests?status=REJECTED").json()["total"] == 0
    assert client.post(f"/api/v1/requests/{first}/accept").status_code == 200
    assert client.post(f"/api/v1/requests/{second}/accept").status_code == 200
    orders = client.get("/api/v1/purchase-orders?pageSize=1&page=1").json()
    assert orders["total"] == 2
    assert orders["totalPages"] == 2
    assert orders["items"][0]["itemCount"] == 2
    assert client.get("/api/v1/purchase-orders?search=wave").json()["total"] == 1
    assert client.get("/api/v1/purchase-orders?search=none").json()["total"] == 0


@pytest.mark.parametrize(
    "route",
    [
        "/api/v1/requests?page=0",
        "/api/v1/requests?pageSize=0",
        "/api/v1/requests?pageSize=101",
        "/api/v1/requests?status=NOT_PO",
        "/api/v1/requests?source=ANY",
        "/api/v1/purchase-orders?page=0",
        "/api/v1/purchase-orders?pageSize=101",
        "/api/v1/purchase-orders?sortBy=unsupported",
        "/api/v1/purchase-orders?sortDirection=sideways",
        "/api/v1/requests?sortBy=unsupported",
        "/api/v1/requests?sortDirection=sideways",
    ],
)
def test_query_validation(application, route) -> None:
    assert application[0].get(route).status_code == 422


@pytest.mark.parametrize(
    "path",
    [
        "/api/v1/requests/9999",
        "/api/v1/purchase-orders/9999",
        "/api/v1/requests/9999/document",
    ],
)
def test_missing_entities_return_404(application, path) -> None:
    assert application[0].get(path).status_code == 404


def test_document_endpoint_serves_original_without_exposing_storage_key(application) -> None:
    client, factory, _app, _ai = application
    original = pdf_bytes()
    request_id, document_id = create_request(application, document=original)
    result = client.get(f"/api/v1/requests/{request_id}/document")
    assert result.status_code == 200
    assert result.content == original
    assert result.headers["content-type"] == "application/pdf"
    assert result.headers["content-disposition"].startswith("inline")
    assert result.headers["cache-control"] == "no-store"
    assert result.headers["x-content-type-options"] == "nosniff"
    with factory.begin() as session:
        session.get(SourceDocument, document_id).storage_key = "../not-allowed.pdf"
    assert client.get(f"/api/v1/requests/{request_id}/document").status_code == 404


@pytest.mark.parametrize(
    "name,contents,mime",
    [
        ("purchase.docx", docx_bytes(), "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
        ("purchase.xlsx", xlsx_bytes(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
    ],
    ids=["docx", "xlsx"],
)
def test_word_and_excel_uploads_are_queued(application, name, contents, mime) -> None:
    client, factory, _app, _ai = application
    result = client.post("/api/v1/requests/upload", files={"file": (name, contents, mime)})
    assert result.status_code == 202
    with factory() as session:
        document = session.get(SourceDocument, result.json()["documentId"])
        assert document.original_filename == name
        assert document.mime_type == mime
