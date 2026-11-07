"""Download samples always use one reference date, including dates inside instructions."""

import re
from datetime import date, timedelta
from io import BytesIO
from zipfile import ZipFile

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfReader

from po_automation.app import create_app
from po_automation.config import Settings
from po_automation.features.demo import router as route_module
from po_automation.features.demo.sample_pdfs import generate_archive, purchase_orders


@pytest.mark.parametrize("reference", [date(2026, 11, 7), date(2026, 11, 8), date(2026, 12, 31), date(2028, 2, 28)])
def test_all_fifteen_documents_have_current_dates_gst_and_clean_presentation(reference):
    data, orders = purchase_orders(reference)
    with ZipFile(BytesIO(generate_archive(reference))) as archive:
        names = [name for name in archive.namelist() if name.endswith(".pdf")]
        assert len(names) == 15
        # PO 03 carries a 12% line to demonstrate the tax check, so it moves to the review folder.
        assert sum(name.startswith("1-correct/") for name in names) == 4
        for name, order in zip(names, orders, strict=True):
            reader = PdfReader(BytesIO(archive.read(name)))
            assert len(reader.pages) == 1
            text = " ".join(reader.pages[0].extract_text().split())
            assert "demo" not in text.lower()
            assert reference.strftime("%d %b %Y") in text
            assert data["buyers"][order["buyer"]]["gstin"] in text
            assert data["supplier"]["gstin"] in text
            assert " ".join(order["instructions"].split()) in text
            dates = re.findall(r"\b\d{1,2} [A-Z][a-z]{2} \d{4}\b", order["instructions"])
            assert dates
            assert date.fromisoformat(order["deliveryDate"]) > reference
            assert date.fromisoformat(order["deliveryDate"]).weekday() < 5
            scheduled = [row["date"] for row in order["plan"].get("deliveries", [])]
            assert scheduled == sorted(set(scheduled))
            for shipment in order["plan"].get("deliveries", []):
                assert date.fromisoformat(shipment["date"]) > reference


def test_download_uses_one_date_and_does_not_cache_yesterdays_zip(monkeypatch):
    dates = iter([date(2026, 11, 7), date(2026, 11, 8)])
    monkeypatch.setattr(route_module, "business_today", lambda: next(dates))
    with TestClient(create_app(Settings(database_url=None, ai_enabled=False))) as client:
        first = client.get("/api/v1/demo/purchase-orders.zip")
        second = client.get("/api/v1/demo/purchase-orders.zip")
    for result, reference in [(first, date(2026, 11, 7)), (second, date(2026, 11, 8))]:
        assert result.status_code == 200
        assert result.headers["cache-control"] == "no-store"
        assert reference.isoformat() in result.headers["content-disposition"]
        assert result.headers["content-type"] == "application/zip"
    assert first.content != second.content
    first_data, first_orders = purchase_orders(date(2026, 11, 7))
    next_data, next_orders = purchase_orders(date(2026, 11, 8))
    assert first_data["poDate"] == "2026-11-07" and next_data["poDate"] == "2026-11-08"
    for first_order, next_order in zip(first_orders, next_orders, strict=True):
        assert (
            timedelta(0)
            <= date.fromisoformat(next_order["deliveryDate"]) - date.fromisoformat(first_order["deliveryDate"])
            <= timedelta(days=3)
        )
