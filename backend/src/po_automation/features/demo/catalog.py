"""Approved Henkel catalog used by demo reset and the standalone SQL seed."""

from collections.abc import Mapping
from decimal import Decimal

from sqlalchemy import delete, insert, select
from sqlalchemy.dialects import mysql
from sqlalchemy.orm import Session
from sqlalchemy.sql import ClauseElement
from sqlalchemy.sql.selectable import ScalarSelect

from ...infra.database.base import Base
from ...infra.database.models.products import Product, ProductDiscountSlab, ProductUnitConversion
from ..products.contracts import ProductInput, normalize_unit


def _product(sku: str, name: str, uom: str, size: int, price: int, *, alias: str | None = None) -> ProductInput:
    if uom == "KG":
        first, second = 500, 2000
        factors = {"BAG": size}
    else:
        first, second = 100, 500
        factors = {"EA": 1, "CS": size, "Carton": size}
    if alias is not None:
        factors[alias] = 1
    return ProductInput.model_validate(
        {
            "sku": sku,
            "name": name,
            "uom": uom,
            "shipper_size": size,
            "list_price": price,
            "tax_rate": 18,
            "discount_slabs": [
                {"min_quantity": first, "max_quantity": Decimal(second) - Decimal("0.001"), "discount_pct": 2},
                {"min_quantity": second, "discount_pct": 4},
            ],
            "unit_conversions": [{"alternate_unit": unit, "factor": factor} for unit, factor in factors.items()],
        },
        by_name=True,
    )


_CATALOG = (
    _product("1335884", "LOCTITE 243 medium-strength threadlocker, 50 mL", "Bottle", 10, 700, alias="Pcs"),
    _product("1367281", "LOCTITE 263 red high-strength threadlocker, 50 mL", "Bottle", 10, 850),
    _product("1511183", "LOCTITE 263 red high-strength threadlocker, 250 mL", "Bottle", 10, 2550),
    _product("848742", "LOCTITE 577 pipe thread sealant, 50 mL", "Bottle", 10, 710),
    _product("1669715", "LOCTITE 401 general-purpose instant adhesive, 20 g", "Bottle", 20, 420, alias="Nos"),
    _product("271857", "LOCTITE 460 low-odour instant adhesive, 20 g", "Bottle", 20, 2200),
    _product("135462", "LOCTITE 454 instant adhesive gel, 20 g", "Tube", 20, 1200),
    _product("2789092", "TEROSON BOND 180 TRUE PRIMERLESS windscreen adhesive, 310 mL", "Cartridge", 12, 400),
    _product("2969712", "TEROSON MS 934 clear polymer sealant, 310 mL", "Cartridge", 12, 1250),
    _product("446180", "TECHNOMELT SUPRA 100 hot-melt adhesive, 25 kg bag-in-box", "KG", 25, 500),
)


def _product_rows() -> list[dict[str, object]]:
    return [product.model_dump(exclude={"discount_slabs", "unit_conversions"}, by_alias=False) for product in _CATALOG]


def _discount_rows(ids: Mapping[str, int | ScalarSelect[int]]) -> list[dict[str, object]]:
    return [
        {"product_id": ids[product.sku], **slab.model_dump(by_alias=False)}
        for product in _CATALOG
        for slab in product.discount_slabs
    ]


def _conversion_rows(ids: Mapping[str, int | ScalarSelect[int]]) -> list[dict[str, object]]:
    return [
        {
            "product_id": ids[product.sku],
            "unit_key": normalize_unit(rule.alternate_unit),
            **rule.model_dump(by_alias=False),
        }
        for product in _CATALOG
        for rule in product.unit_conversions
    ]


def restore_demo_catalog(session: Session, images: Mapping[str, str | None] | None = None) -> None:
    """Replace the entire product master after the caller clears order data."""
    session.execute(delete(Product))  # Cascades to the existing discounts and alternate units.
    products = [Product(**values, image_file=(images or {}).get(str(values["sku"]))) for values in _product_rows()]
    session.add_all(products)
    session.flush()
    ids = {product.sku: product.id for product in products}
    session.execute(insert(ProductDiscountSlab), _discount_rows(ids))
    session.execute(insert(ProductUnitConversion), _conversion_rows(ids))


def _mysql_sql(statement: ClauseElement) -> str:
    compiled = statement.compile(dialect=mysql.dialect(), compile_kwargs={"literal_binds": True})
    return str(compiled).replace(" \n", " ")


def _mysql_insert(model: type[Base], rows: list[dict[str, object]]) -> str:
    statement = _mysql_sql(insert(model).values(rows))
    return statement.replace(" VALUES (", " VALUES\n    (", 1).replace("), (", "),\n    (")


def render_mysql_seed() -> str:
    """Render the standalone import, which updates catalog SKUs without clearing other data."""
    ids = {product.sku: select(Product.id).where(Product.sku == product.sku).scalar_subquery() for product in _CATALOG}
    catalog_ids = select(Product.id).where(Product.sku.in_(tuple(ids)))
    statements = [
        "START TRANSACTION",
        _mysql_insert(Product, _product_rows())
        + "\nAS incoming\nON DUPLICATE KEY UPDATE\n"
        + ",\n".join(
            f"    {column} = incoming.{column}" for column in ("name", "uom", "shipper_size", "list_price", "tax_rate")
        ),
    ]
    for model, rows in (
        (ProductDiscountSlab, _discount_rows(ids)),
        (ProductUnitConversion, _conversion_rows(ids)),
    ):
        clear = delete(model).where(model.product_id.in_(catalog_ids))
        statements.append(_mysql_sql(clear))
        statements.append(_mysql_insert(model, rows))
    statements.append("COMMIT")
    return (
        "-- Generated by po_automation.features.demo.catalog. Edit the catalog there.\n"
        "-- Approved Henkel POC catalog. SKUs are Henkel IDHs and prices are demo INR before GST per standard unit.\n"
        "-- From the repo root in PowerShell, after upgrading the database to Alembic head:\n"
        "--     Get-Content -Raw backend/seeds/products.sql | mysql.exe --batch -u YOUR_USER -p YOUR_DATABASE\n"
        "-- Reruns replace the product values, discount slabs, and unit conversions for these ten SKUs.\n"
        "-- Then, from backend, copy and attach the preset image files:\n"
        "--     uv run --locked python -m po_automation.features.products.seed_images\n\n"
        + ";\n\n".join(statements)
        + ";\n"
    )


if __name__ == "__main__":
    print(render_mysql_seed(), end="")
