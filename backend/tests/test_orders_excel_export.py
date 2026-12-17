"""Complete, styled bulk downloads against the real API and accepted snapshots."""

from datetime import UTC, datetime
from io import BytesIO
from math import ceil
from pathlib import Path

import pytest
from openpyxl import load_workbook
from openpyxl.worksheet._writer import ALL_TEMP_FILES
from sqlalchemy import event, func, select
from test_po_ai_pipeline import sample_po
from test_po_review_api import application as application
from test_po_review_api import assert_problem, create_request

import po_automation.features.orders.excel_export as excel_module
import po_automation.features.orders.router as router_module
import po_automation.features.orders.service as service_module
from po_automation.features.orders.contracts import OrderDetails
from po_automation.features.orders.excel_export import ExcelExportTooLarge, write_orders_excel
from po_automation.infra.database.models.orders import PORequest, PurchaseOrder


def test_bulk_export_contains_all_pages_and_only_accepted_snapshots(application, monkeypatch) -> None:
    client, factory, app, _ai = application
    monkeypatch.setattr(service_module, "EXPORT_BATCH_SIZE", 2)
    order_ids = []
    for index in range(21):
        data = sample_po()
        data["poNumber"] = "DUPLICATE-PO" if index < 2 else f"PO-{index}"
        data["buyer"]["name"] = f"Customer {index}"
        data["items"] = list(reversed(data["items"]))
        data["items"][0]["sourceLineNumber"] = "00020"
        request_id, _ = create_request(application, data=data)
        if index == 0:
            assert (
                client.patch(
                    f"/api/v1/requests/{request_id}",
                    json={
                        "notes": "Reviewed ✓\nCall before delivery",
                        "paymentTerms": "Net 30 days",
                        "deliveryInstructions": "Receiving bay\nCall first",
                        "requestedDeliveryDate": "2026-10-25",
                    },
                ).status_code
                == 200
            )
        accepted = client.post(f"/api/v1/requests/{request_id}/accept")
        assert accepted.status_code == 200, accepted.text
        order_ids.append(accepted.json()["purchaseOrderId"])
        with factory.begin() as session:
            order = session.get(PurchaseOrder, order_ids[-1])
            order.created_at = datetime(2026, 10, 10 + index % 3, 10, tzinfo=UTC)
            source = session.get(PORequest, request_id)
            source.buyer_name = "Changed source draft"
            source.notes = "Changed source notes"

    pending, _ = create_request(application)
    rejected, _ = create_request(application)
    processing, _ = create_request(application, extract=False)
    assert client.post(f"/api/v1/requests/{rejected}/reject", json={"reason": "Duplicate"}).status_code == 200
    assert client.get(f"/api/v1/requests/{pending}").json()["status"] == "PENDING_REVIEW"
    assert client.get(f"/api/v1/requests/{processing}").json()["status"] == "PROCESSING"
    assert client.get("/api/v1/purchase-orders?pageSize=20").json()["totalPages"] == 2
    before = [client.get(f"/api/v1/purchase-orders/{order_id}").json() for order_id in order_ids]

    statements = []
    engine = factory.kw["bind"]

    def record(_connection, _cursor, statement, _parameters, _context, _many):
        statements.append(statement)

    event.listen(engine, "before_cursor_execute", record)
    try:
        response = client.get("/api/v1/purchase-orders/export/excel?search=does-not-exist&page=999&pageSize=1")
    finally:
        event.remove(engine, "before_cursor_execute", record)
    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == excel_module.XLSX_MEDIA_TYPE
    assert response.headers["content-disposition"] == (
        f'attachment; filename="Purchase-Orders-{datetime.now(UTC):%Y-%m-%d}.xlsx"'
    )
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert int(response.headers["content-length"]) == len(response.content)
    item_queries = [sql for sql in statements if "FROM purchase_order_items" in sql and "count(" not in sql]
    assert len(item_queries) == ceil(len(order_ids) / 2)  # One item query per batch, never per order.

    with BytesIO(response.content) as file:
        workbook = load_workbook(file)
        assert workbook.sheetnames == ["Purchase Orders", "Line Items"]
        orders = workbook["Purchase Orders"]
        items = workbook["Line Items"]
        assert orders.max_row == 22 and items.max_row == 43
        assert orders.max_column == 23 and items.max_column == 14
        expected_order = sorted(before, key=lambda entry: (entry["createdAt"], entry["id"]), reverse=True)
        assert [row[0].value for row in list(orders.rows)[1:]] == [str(entry["id"]) for entry in expected_order]
        rows_by_id = {row[0].value: row for row in list(orders.rows)[1:]}
        row = rows_by_id[str(order_ids[0])]
        fields = {cell.value: row[index] for index, cell in enumerate(orders[1])}
        po = before[0]["po"]
        assert fields["PO Number"].value == "DUPLICATE-PO"
        assert fields["PO Date"].value.date().isoformat() == po["poDate"]
        assert fields["Created At (UTC)"].value.isoformat() == "2026-10-10T10:00:00"
        assert fields["Currency"].value == "INR" and fields["Item Count"].value == 2
        for prefix, party in [("Customer", "buyer"), ("Supplier", "supplier")]:
            assert fields[f"{prefix} Name"].value == po[party]["name"]
            assert fields[f"{prefix} GSTIN"].value == po[party]["gstin"]
            assert fields[f"{prefix} Address"].value == po[party]["address"]
        for prefix, party in [("Billing", "billTo"), ("Shipping", "shipTo")]:
            assert fields[f"{prefix} Name"].value == po[party]["name"]
            assert fields[f"{prefix} Address"].value == po[party]["address"]
        assert fields["Grand Total (INR)"].value == 8997.5
        assert fields["Grand Total (INR)"].number_format == "#,##0.00"
        assert fields["Grand Total (INR)"].font.bold
        assert fields["Notes"].value == "Reviewed ✓\nCall before delivery"
        assert fields["Delivery Instructions"].value == "Receiving bay\nCall first"
        assert fields["Payment Terms"].value == "Net 30 days"
        assert fields["Delivery Date"].value.date().isoformat() == "2026-10-25"
        for label, key in [
            ("Subtotal (INR)", "subtotal"),
            ("Tax Amount (INR)", "taxAmount"),
        ]:
            assert fields[label].value == (float(po["totals"][key]) if po["totals"][key] is not None else None)
        assert orders.freeze_panes == "C2" and orders.auto_filter.ref == "A1:W22"
        assert items.freeze_panes == "D2" and items.auto_filter.ref == "A1:N43"
        assert not orders.sheet_view.showGridLines and not items.sheet_view.showGridLines
        assert orders["A1"].fill.fgColor.rgb == "00153A5B"
        assert orders["A1"].font.color.rgb == "00FFFFFF" and orders["A1"].font.bold
        assert orders["A2"].fill.fgColor.rgb == "00F4F7FB"
        assert orders["A3"].fill.patternType is None
        assert orders["W2"].alignment.wrap_text and orders.column_dimensions["W"].width == 55
        assert workbook.properties.creator == "PO Automation"
        item_rows = list(items.rows)[1:]
        assert [int(item[0].value) for item in item_rows] == [entry["id"] for entry in expected_order for _ in range(2)]
        assert [item[3].value for item in item_rows] == [1, 2] * 21
        assert items["M1"].value == "PO Line Number"
        assert [item[12].value for item in item_rows] == ["00020", None] * 21
        assert len([item for item in item_rows if item[1].value == "DUPLICATE-PO"]) == 4
        workbook.close()
    assert [client.get(f"/api/v1/purchase-orders/{order_id}").json() for order_id in order_ids] == before
    with factory() as session:
        assert session.scalar(select(func.count(PurchaseOrder.id))) == 21
    assert app.state.order_service is not None


def test_bulk_empty_workbook_and_row_limit_error_are_complete(application, monkeypatch) -> None:
    client, _factory, _app, _ai = application
    spool = router_module.SpooledTemporaryFile
    outputs = []

    def disk_spool(**_kwargs):
        output = spool(max_size=1, mode="w+b")
        output.rollover()
        outputs.append(output)
        return output

    monkeypatch.setattr(router_module, "SpooledTemporaryFile", disk_spool)
    empty = client.get("/api/v1/purchase-orders/export/excel")
    assert empty.status_code == 200
    workbook = load_workbook(BytesIO(empty.content))
    assert workbook["Purchase Orders"].max_row == workbook["Line Items"].max_row == 1
    workbook.close()
    assert outputs[0].closed  # File-backed downloads release their file handle after sending.
    order_ids = []
    for _index in range(2):
        request_id, _ = create_request(application)
        order_ids.append(
            client.post(f"/api/v1/requests/{request_id}/accept", json={"allowDuplicate": True}).json()[
                "purchaseOrderId"
            ]
        )
    monkeypatch.setattr(excel_module, "EXCEL_MAX_DATA_ROWS", 3)
    tempfiles = set(ALL_TEMP_FILES)
    assert_problem(client.get("/api/v1/purchase-orders/export/excel"), "orders.export_too_large", 413)
    assert set(ALL_TEMP_FILES) == tempfiles
    assert outputs[-1].closed  # Failed exports also release their output file.
    assert client.get(f"/api/v1/purchase-orders/{order_ids[0]}/export/excel").status_code == 200


def test_bulk_preserves_long_text_codes_precision_and_styles_single_export() -> None:
    data = sample_po()
    data["notes"] = "Multiline résumé ✓\n" * 400
    first = {**data["items"][0], "productCode": "000123", "hsnCode": "003505", "description": "=SUM(1,2)"}
    data["items"] = [{**first, "lineNumber": line} for line in range(1, 501)]
    data["items"][0]["unitPrice"] = "12345678901234.1234"
    data["items"][1]["description"] = "Long description " * 500
    now = datetime(2026, 10, 12, 10, tzinfo=UTC)
    order = OrderDetails.model_validate(
        {
            "id": 9_007_199_254_740_993,
            "sourceRequestId": 1,
            "sourceRequestReference": "REQ-222222222222",
            "po": data,
            "acceptedAt": now,
            "createdAt": now,
            "updatedAt": now,
        }
    )
    output = BytesIO()
    write_orders_excel(iter([order]), output)
    workbook = load_workbook(BytesIO(output.getvalue()))
    items = workbook["Line Items"]
    assert items.max_row == 501 and items["D501"].value == 500
    assert items["A2"].value == str(order.id) and items["A2"].data_type == "s"
    assert items["E2"].value == "000123" and items["G2"].value == "003505"
    assert items["F2"].value == "=SUM(1,2)" and items["F2"].data_type == "s"
    assert items["F3"].value == data["items"][1]["description"].strip()
    assert items.row_dimensions[3].height == 409  # Long descriptions have readable wrapped rows.
    assert items["J2"].value == "12345678901234.1234" and items["J2"].data_type == "s"
    assert items["H2"].value == 25 and items["H2"].alignment.horizontal == "right"
    assert items["K2"].value == 18 and items["K2"].number_format == '0.####"%"'
    assert workbook["Purchase Orders"]["W2"].value == data["notes"].strip()
    assert workbook["Purchase Orders"].row_dimensions[2].height == 409
    workbook.close()

    single = load_workbook(BytesIO(excel_module.build_order_excel(order)))
    assert single["Line Items"]["A1"].fill.fgColor.rgb == "00153A5B"
    assert single["Line Items"]["A1"].font.color.rgb == "00FFFFFF"
    assert single["Line Items"]["A2"].fill.fgColor.rgb == "00F4F7FB"
    details = single["Order Details"]
    total = next(row[1] for row in details.rows if row[0].value == "Grand Total (INR)")
    assert total.font.bold and total.fill.fgColor.rgb == "00E0EEF5"
    assert details["A1"].font.size == 20 and not details.sheet_view.showGridLines
    single.close()


def test_streaming_limit_and_failed_iteration_discard_partial_workbook(monkeypatch) -> None:
    now = datetime(2026, 10, 12, 10, tzinfo=UTC)
    order = OrderDetails.model_validate(
        {
            "id": 1,
            "sourceRequestId": 1,
            "sourceRequestReference": "REQ-222222222222",
            "po": sample_po(),
            "acceptedAt": now,
            "createdAt": now,
            "updatedAt": now,
        }
    )
    monkeypatch.setattr(excel_module, "EXCEL_MAX_DATA_ROWS", 2)
    before = set(ALL_TEMP_FILES)
    output = BytesIO()
    with pytest.raises(ExcelExportTooLarge):
        write_orders_excel(iter([order, order]), output)
    assert output.getvalue() == b"" and set(ALL_TEMP_FILES) == before

    def failed_orders():
        yield order
        raise RuntimeError("database failure")

    with pytest.raises(RuntimeError, match="database failure"):
        write_orders_excel(failed_orders(), output)
    assert output.getvalue() == b"" and set(ALL_TEMP_FILES) == before
    assert all(Path(name).exists() for name in ALL_TEMP_FILES)
