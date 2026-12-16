"""Product JSON imports are atomic and retain external image URLs."""

import json
from decimal import Decimal
from pathlib import Path

import pytest
from sqlalchemy import event, func, select
from test_product_images import image_bytes, reset, upload
from test_products_api import application as product_application
from test_products_api import product_body

from po_automation.infra.database.models.products import Product, ProductDiscountSlab, ProductUnitConversion

application = product_application


def record(**overrides):
    body = product_body(sku="GENERIC-1")
    body["unitPrice"] = body.pop("listPrice")
    return {**body, **overrides}


def import_file(client, body, *, filename="products.json"):
    content = body if isinstance(body, bytes) else json.dumps(body).encode()
    return client.post("/api/v1/products/import", files={"file": (filename, content, "application/json")})


def test_import_prepared_json_images_rules_edit_and_reset(application):
    client, factory = application
    content = (Path(__file__).resolve().parents[1] / "seeds/products.json").read_bytes()
    response = import_file(client, b"\xef\xbb\xbf" + content)
    assert response.status_code == 201, response.text
    assert response.json() == {"imported": 10}
    result = client.get("/api/v1/products").json()
    assert result["total"] == 10
    paper = next(item for item in result["items"] if item["sku"] == "OFF-PAPER-A4")
    expected = json.loads(content)["products"][0]
    assert paper["imageUrl"] == expected["imageUrl"]
    details = client.get(f"/api/v1/products/{paper['id']}").json()
    assert [(rule["alternateUnit"], Decimal(rule["factor"])) for rule in details["unitConversions"]] == [
        (rule["alternateUnit"], Decimal(rule["factor"])) for rule in expected["unitConversions"]
    ]
    assert len(details["discountSlabs"]) == 2
    assert float(details["listPrice"]) == 280
    # A normal edit keeps the remote URL; explicit replacement switches to a local file.
    body = {
        key: details[key] for key in ("sku", "name", "uom", "shipperSize", "listPrice", "taxRate", "unitConversions")
    }
    body["discountSlabs"] = expected["discountSlabs"]
    edited = client.put(f"/api/v1/products/{paper['id']}", json={**body, "name": "Updated paper"})
    assert edited.status_code == 200
    assert edited.json()["imageUrl"] == expected["imageUrl"]
    replaced = upload(client, body, paper["id"], blob=image_bytes()).json()
    assert client.get(replaced["imageUrl"]).status_code == 200
    with factory() as session:
        assert session.get(Product, paper["id"]).image_url is None
    reset(client)
    with factory() as session:
        for model in (Product, ProductDiscountSlab, ProductUnitConversion):
            assert session.scalar(select(func.count()).select_from(model)) == 0
    # It is possible to import the same master again after a reset.
    assert import_file(client, content).status_code == 201


def test_existing_sku_rolls_back_the_whole_import(application):
    client, _ = application
    assert client.post("/api/v1/products", json=product_body(sku="EXISTING")).status_code == 201
    before = client.get("/api/v1/products").json()
    response = import_file(client, {"products": [record(), record(sku=" existing ")]})
    assert response.status_code == 409
    assert client.get("/api/v1/products").json() == before


@pytest.mark.parametrize(
    "body",
    [
        b"{broken",
        b"\xff",
        {"products": []},
        {"products": [record(), record(sku=" generic-1 ")]},
        {"products": [record(), record(sku="OTHER", name=" ")]},
        {"products": [record(imageUrl="javascript:alert(1)")]},
        {"products": [record(imageUrl="https://user:password@example.com/product.png")]},
        {"products": [record(unitConversions=[{"alternateUnit": "Bottle", "factor": 1}])]},
        {
            "products": [
                record(
                    discountSlabs=[
                        {"minQuantity": 1, "maxQuantity": 10, "discountPct": 2},
                        {"minQuantity": 10, "discountPct": 4},
                    ]
                )
            ]
        },
        {"products": [record(unknownField=True)]},
        {"products": [record()] * 1001},
    ],
)
def test_invalid_import_creates_no_products(application, body):
    client, _ = application
    response = import_file(client, body)
    assert response.status_code == 422, response.text
    assert client.get("/api/v1/products").json()["total"] == 0


def test_upload_limits_and_row_error_location(application):
    client, _ = application
    assert import_file(client, {"products": [record()]}, filename="products.txt").status_code == 415
    assert import_file(client, b" " * (5 * 1024 * 1024 + 1)).status_code == 413
    response = import_file(client, {"products": [record(), record(sku="NEXT", unitPrice=-1)]})
    assert "Product 2 (unitPrice)" in response.json()["detail"]
    assert client.get("/api/v1/products").json()["total"] == 0


def test_database_failure_rolls_back_products_and_children(application):
    client, factory = application
    with factory() as session:
        engine = session.get_bind()

    def fail_conversion(_conn, _cursor, statement, _parameters, _context, _executemany):
        if statement.lower().startswith("insert into product_unit_conversions"):
            raise RuntimeError("Injected failure")

    event.listen(engine, "before_cursor_execute", fail_conversion)
    try:
        response = import_file(client, {"products": [record(unitConversions=[{"alternateUnit": "CS", "factor": 24}])]})
        assert response.status_code == 500
    finally:
        event.remove(engine, "before_cursor_execute", fail_conversion)
    with factory() as session:
        for model in (Product, ProductDiscountSlab, ProductUnitConversion):
            assert session.scalar(select(func.count()).select_from(model)) == 0
