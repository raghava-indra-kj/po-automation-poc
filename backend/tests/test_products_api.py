"""Product master API tests against the real FastAPI app and an offline relational test database."""

from decimal import Decimal
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from processing_fixtures import processing_test_database
from pydantic import SecretStr
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from test_po_review_api import assert_problem

import po_automation.app as app_module
from po_automation.config import Settings
from po_automation.infra.database.models.products import Product, ProductDiscountSlab, ProductUnitConversion

PRODUCTS = "/api/v1/products"


@pytest.fixture
def application(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    engine, factory = processing_test_database(tmp_path / "products.sqlite")

    class FakeDatabase:
        def __init__(self, _url):
            self.session_factory = factory

        def dispose(self):
            engine.dispose()

    monkeypatch.setattr(app_module, "Database", FakeDatabase)
    app = app_module.create_app(
        Settings(
            database_url=SecretStr("mysql+pymysql://fake/db"),
            processing_enabled=False,
            ai_enabled=False,
            document_storage_dir=tmp_path / "documents",
            product_image_dir=tmp_path / "product-images",
        )
    )
    with TestClient(app) as client:
        yield client, factory


def product_body(**overrides: object) -> dict[str, object]:
    body: dict[str, object] = {
        "sku": "DEMO-L243-050",
        "name": "LOCTITE 243 - medium-strength threadlocker",
        "uom": "Bottle",
        "shipperSize": 24,
        "listPrice": "850",
        "taxRate": "18",
        "discountSlabs": [
            {"minQuantity": "96", "maxQuantity": None, "discountPct": "10"},
            {"minQuantity": "1", "maxQuantity": "47", "discountPct": "0"},
            {"minQuantity": "48", "maxQuantity": "95", "discountPct": "5"},
        ],
    }
    body.update(overrides)
    return body


def create_product(client: TestClient, **overrides: object) -> dict[str, object]:
    response = client.post(PRODUCTS, json=product_body(**overrides))
    assert response.status_code == 201, response.text
    return response.json()


def slab_values(product: dict[str, object]) -> list[tuple[Decimal, Decimal | None, Decimal]]:
    return [
        (
            Decimal(slab["minQuantity"]),
            None if slab["maxQuantity"] is None else Decimal(slab["maxQuantity"]),
            Decimal(slab["discountPct"]),
        )
        for slab in product["discountSlabs"]
    ]


def test_create_and_get_product_with_sorted_slabs(application) -> None:
    client, _factory = application
    created = create_product(client, sku="  DEMO-L243-050  ", name=" LOCTITE 243 ")

    assert created["sku"] == "DEMO-L243-050"
    assert created["name"] == "LOCTITE 243"
    assert created["shipperSize"] == 24
    assert Decimal(created["listPrice"]) == Decimal("850")
    assert slab_values(created) == [
        (Decimal("1"), Decimal("47"), Decimal("0")),
        (Decimal("48"), Decimal("95"), Decimal("5")),
        (Decimal("96"), None, Decimal("10")),
    ]
    assert created["createdAt"] and created["updatedAt"]

    fetched = client.get(f"{PRODUCTS}/{created['id']}")
    assert fetched.status_code == 200
    assert fetched.json() == created


def test_product_without_slabs_is_allowed(application) -> None:
    client, _factory = application
    created = create_product(client, discountSlabs=[])
    assert created["discountSlabs"] == []
    assert created["unitConversions"] == []


def test_unit_conversions_are_product_specific_and_survive_omitted_updates(application) -> None:
    client, factory = application
    created = create_product(
        client,
        unitConversions=[{"alternateUnit": "  Full  carton ", "factor": "24.5"}],
    )
    assert created["unitConversions"] == [{"alternateUnit": "Full  carton", "factor": "24.500000"}]
    other = create_product(client, sku="OTHER", unitConversions=[{"alternateUnit": "full carton", "factor": "6"}])
    assert other["unitConversions"] == [{"alternateUnit": "full carton", "factor": "6.000000"}]

    url = f"{PRODUCTS}/{created['id']}"
    updated = client.put(url, json=product_body(name="Updated"))
    assert updated.status_code == 200, updated.text
    assert updated.json()["unitConversions"] == created["unitConversions"]
    assert_problem(client.put(url, json=product_body(uom="Carton")), "products.conversions_required", 422)
    assert client.get(url).json()["uom"] == "Bottle"

    cleared = client.put(url, json=product_body(uom="Carton", unitConversions=[]))
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["uom"] == "Carton"
    assert cleared.json()["unitConversions"] == []
    assert client.delete(f"{PRODUCTS}/{other['id']}").status_code == 204
    with factory() as session:
        assert session.scalar(select(func.count()).select_from(ProductUnitConversion)) == 0


def test_list_products_searches_sku_and_name_with_paging(application) -> None:
    client, _factory = application
    create_product(client, sku="DEMO-L243-050", name="LOCTITE 243 threadlocker")
    create_product(client, sku="DEMO-L638-050", name="LOCTITE 638 retaining compound")
    create_product(client, sku="DEMO-BC750-20KG", name="BONDERITE C-NE 750 cleaner")

    everything = client.get(PRODUCTS).json()
    assert everything["total"] == 3
    assert [item["sku"] for item in everything["items"]] == ["DEMO-BC750-20KG", "DEMO-L243-050", "DEMO-L638-050"]
    assert "discountSlabs" not in everything["items"][0]
    assert "unitConversions" not in everything["items"][0]

    by_sku = client.get(PRODUCTS, params={"search": "l638"}).json()
    assert [item["sku"] for item in by_sku["items"]] == ["DEMO-L638-050"]

    by_name = client.get(PRODUCTS, params={"search": "cleaner"}).json()
    assert [item["sku"] for item in by_name["items"]] == ["DEMO-BC750-20KG"]

    page = client.get(PRODUCTS, params={"page": 2, "pageSize": 2}).json()
    assert page["total"] == 3
    assert page["totalPages"] == 2
    assert [item["sku"] for item in page["items"]] == ["DEMO-L638-050"]

    wildcard = client.get(PRODUCTS, params={"search": "%"}).json()
    assert wildcard["total"] == 0


def test_duplicate_sku_is_rejected_ignoring_case_and_spaces(application) -> None:
    client, _factory = application
    first = create_product(client, sku="DEMO-L243-050")
    second = create_product(client, sku="DEMO-L638-050")

    assert_problem(client.post(PRODUCTS, json=product_body(sku=" demo-l243-050 ")), "products.duplicate_sku", 409)
    assert_problem(
        client.put(f"{PRODUCTS}/{second['id']}", json=product_body(sku="demo-L243-050")),
        "products.duplicate_sku",
        409,
    )

    # Re-saving a product with its own SKU in different case is not a duplicate.
    renamed = client.put(f"{PRODUCTS}/{first['id']}", json=product_body(sku="demo-l243-050"))
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["sku"] == "demo-l243-050"


def test_update_replaces_fields_and_all_slabs(application) -> None:
    client, factory = application
    created = create_product(client)

    response = client.put(
        f"{PRODUCTS}/{created['id']}",
        json=product_body(
            name="LOCTITE 243 (updated)",
            uom="Pack",
            shipperSize=12,
            listPrice="900.5",
            discountSlabs=[{"minQuantity": "120", "maxQuantity": None, "discountPct": "7.5"}],
        ),
    )
    assert response.status_code == 200, response.text
    updated = response.json()
    assert updated["id"] == created["id"]
    assert updated["name"] == "LOCTITE 243 (updated)"
    assert updated["uom"] == "Pack"
    assert updated["shipperSize"] == 12
    assert Decimal(updated["listPrice"]) == Decimal("900.5")
    assert slab_values(updated) == [(Decimal("120"), None, Decimal("7.5"))]

    with factory() as session:
        assert session.scalar(select(func.count()).select_from(ProductDiscountSlab)) == 1


def test_delete_removes_product_and_its_slabs(application) -> None:
    client, factory = application
    created = create_product(client)

    response = client.delete(f"{PRODUCTS}/{created['id']}")
    assert response.status_code == 204
    assert response.content == b""

    assert_problem(client.get(f"{PRODUCTS}/{created['id']}"), "products.not_found", 404)
    with factory() as session:
        assert session.scalar(select(func.count()).select_from(Product)) == 0
        assert session.scalar(select(func.count()).select_from(ProductDiscountSlab)) == 0


def test_unknown_product_returns_not_found(application) -> None:
    client, _factory = application
    assert_problem(client.get(f"{PRODUCTS}/999"), "products.not_found", 404)
    assert_problem(client.put(f"{PRODUCTS}/999", json=product_body()), "products.not_found", 404)
    assert_problem(client.delete(f"{PRODUCTS}/999"), "products.not_found", 404)


@pytest.mark.parametrize(
    "overrides",
    [
        {"sku": "   "},
        {"name": ""},
        {"uom": " "},
        {"shipperSize": 0},
        {"listPrice": "-1", "taxRate": "18"},
        {"listPrice": "1.12345", "taxRate": "18"},
        {"unitConversions": [{"alternateUnit": " ", "factor": "1"}]},
        {"unitConversions": [{"alternateUnit": " bottle ", "factor": "1"}]},
        {"unitConversions": [{"alternateUnit": "Case", "factor": "0"}]},
        {"unitConversions": [{"alternateUnit": "Case", "factor": "0.1234567"}]},
        {
            "unitConversions": [
                {"alternateUnit": " Full Carton ", "factor": "24"},
                {"alternateUnit": "full   carton", "factor": "30"},
            ]
        },
        {"discountSlabs": [{"minQuantity": "0", "maxQuantity": None, "discountPct": "5"}]},
        {"discountSlabs": [{"minQuantity": "10", "maxQuantity": "5", "discountPct": "5"}]},
        {"discountSlabs": [{"minQuantity": "1", "maxQuantity": None, "discountPct": "100.01"}]},
        {"discountSlabs": [{"minQuantity": "1", "maxQuantity": None, "discountPct": "-1"}]},
        {
            "discountSlabs": [
                {"minQuantity": "1", "maxQuantity": "50", "discountPct": "0"},
                {"minQuantity": "50", "maxQuantity": None, "discountPct": "5"},
            ]
        },
        {
            "discountSlabs": [
                {"minQuantity": "1", "maxQuantity": None, "discountPct": "0"},
                {"minQuantity": "100", "maxQuantity": None, "discountPct": "5"},
            ]
        },
        {
            "discountSlabs": [
                {"minQuantity": "10", "maxQuantity": "20", "discountPct": "0"},
                {"minQuantity": "10", "maxQuantity": "20", "discountPct": "5"},
            ]
        },
    ],
)
def test_invalid_product_input_is_rejected(application, overrides: dict[str, object]) -> None:
    client, factory = application
    assert_problem(client.post(PRODUCTS, json=product_body(**overrides)), "common.invalid_request", 422)
    with factory() as session:
        assert session.scalar(select(func.count()).select_from(Product)) == 0


def test_slab_gaps_are_allowed(application) -> None:
    client, _factory = application
    created = create_product(
        client,
        discountSlabs=[
            {"minQuantity": "48", "maxQuantity": "95", "discountPct": "5"},
            {"minQuantity": "200", "maxQuantity": None, "discountPct": "12"},
        ],
    )
    assert len(created["discountSlabs"]) == 2


def test_database_enforces_product_and_slab_constraints(application) -> None:
    _client, factory = application
    with pytest.raises(IntegrityError), factory.begin() as session:
        session.add(
            Product(sku="BAD", name="Bad", uom="EA", shipper_size=0, list_price=Decimal("1"), tax_rate=Decimal("18"))
        )

    with factory.begin() as session:
        product = Product(
            sku="OK", name="Ok", uom="EA", shipper_size=1, list_price=Decimal("1"), tax_rate=Decimal("18")
        )
        session.add(product)
        session.flush()
        product_id = product.id

    for slab in (
        {"min_quantity": Decimal("0"), "max_quantity": None, "discount_pct": Decimal("1")},
        {"min_quantity": Decimal("10"), "max_quantity": Decimal("5"), "discount_pct": Decimal("1")},
        {"min_quantity": Decimal("1"), "max_quantity": None, "discount_pct": Decimal("101")},
    ):
        with pytest.raises(IntegrityError), factory.begin() as session:
            session.add(ProductDiscountSlab(product_id=product_id, **slab))
