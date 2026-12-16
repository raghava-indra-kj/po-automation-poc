"""The two public samples exercise real review rules through acceptance, without a live AI call."""

from datetime import date
from decimal import Decimal

import pytest
import test_delivery_demo_acceptance as walkthrough
from processing_fixtures import sample_product_inputs
from test_po_review_api import application as application

from po_automation.features.demo.sample_pdfs import purchase_orders


@pytest.mark.parametrize("index", [0, 1])
def test_public_sample_checks_resolutions_and_accepted_values(application, monkeypatch, index):
    client, _, _, _ = application
    data, orders = purchase_orders(date(2026, 11, 9))
    monkeypatch.setattr(walkthrough, "DATA", data)
    monkeypatch.setattr(walkthrough, "_CATALOG", sample_product_inputs())
    order = orders[index]
    ids = walkthrough.add_catalog(client)
    request_id = walkthrough.upload(application, order)
    url = f"/api/v1/requests/{request_id}"
    if index == 1:
        assert client.post(f"{url}/accept").status_code == 422
    walkthrough.review(client, request_id, order, ids)
    details = client.get(url).json()
    lines = details["po"]["items"]
    assert len(lines) == (5 if index == 0 else 6)
    calculated_total = sum(
        Decimal(line["quantity"]) * Decimal(line["unitPrice"]) * (1 + Decimal(line["taxRate"]) / 100) for line in lines
    )
    assert calculated_total == Decimal("11540.40" if index == 0 else "11894.40")
    if index == 1:
        by_number = {line["lineNumber"]: line for line in lines}
        assert Decimal(by_number[2]["unitPrice"]) == Decimal("9.8")
        assert Decimal(by_number[3]["quantity"]) == 20
        assert by_number[3]["uom"] == "Piece"
        assert Decimal(by_number[3]["unitPrice"]) == 60
        assert Decimal(by_number[3]["lineAmount"]) == 1200
        assert Decimal(by_number[4]["quantity"]) == 20
        assert Decimal(by_number[5]["taxRate"]) == 18
        assert by_number[6]["productCode"] == "OFF-CLIPS-100"
        assert 7 not in by_number
    accepted = client.post(f"{url}/accept")
    assert accepted.status_code == 200, accepted.text
