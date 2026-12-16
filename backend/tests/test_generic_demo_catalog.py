"""The review JSON and public sample PDFs remain useful without any automatic seed feature."""

import json
from datetime import date
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

from pypdf import PdfReader

from po_automation.features.demo.sample_pdfs import generate_archive, purchase_orders


def test_sample_codes_match_review_json_and_archive_is_neutral():
    source = Path(__file__).resolve().parents[1] / "seeds/products.json"
    products = json.loads(source.read_text(encoding="utf-8"))["products"]
    data, orders = purchase_orders(date(2026, 12, 16))
    assert len(products) == 10
    assert set(data["products"]) == {product["sku"] for product in products}
    assert all(product["imageUrl"].startswith("https://ik.imagekit.io/") for product in products)
    assert [len(order["lines"]) for order in orders] == [5, 7]
    with ZipFile(BytesIO(generate_archive(date(2026, 12, 16)))) as archive:
        pdfs = [name for name in archive.namelist() if name.endswith(".pdf")]
        assert len(pdfs) == 2
        for name in pdfs:
            reader = PdfReader(BytesIO(archive.read(name)))
            assert len(reader.pages) == 1
            text = "\n".join(page.extract_text() for page in reader.pages)
            assert "Oakridge Office Supplies" in text and "Deccan Fastening Solutions" in text
            assert "OFF-PAPER-A4" in text
        guide = archive.read("purchase-orders.md").decode()
        assert "11,540.40" in guide and "11,894.40" in guide
        assert "14,335.50" in guide
