"""Verify offline MySQL migrations and optionally exercise a disposable MySQL test database."""

import os
import subprocess
import sys
from datetime import datetime
from decimal import Decimal
from pathlib import Path
from urllib.parse import urlsplit

import pytest
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import MetaData, create_engine, inspect, select, text
from sqlalchemy.exc import DBAPIError

import po_automation.infra.database.models  # noqa: F401
from alembic import command
from po_automation.infra.database.base import Base

ROOT = Path(__file__).resolve().parents[1]
DELIVERY_TABLES = {"delivery_plans", "planned_deliveries", "planned_delivery_items"}
CONVERSION_TABLES = {"product_unit_conversions"}


def test_initial_migration_generates_all_mysql_tables() -> None:
    env = dict(os.environ)
    env["APP_DATABASE_URL"] = "mysql+pymysql://dummy:dummy@127.0.0.1:3306/po_automation?charset=utf8mb4"
    run = subprocess.run(
        [sys.executable, "-m", "alembic", "-c", "alembic.ini", "upgrade", "head", "--sql"],
        cwd=ROOT,
        env=env,
        capture_output=True,
        text=True,
        check=True,
    )
    ddl = run.stdout
    assert "ALTER TABLE products ADD COLUMN image_file VARCHAR(40)" in ddl
    assert "ALTER TABLE products ADD COLUMN image_url VARCHAR(2048)" in ddl
    assert "ALTER TABLE processing_attempts ADD COLUMN raw_ai_response LONGTEXT" in ddl
    assert "ALTER TABLE po_request_items ADD COLUMN source_line_number VARCHAR(100)" in ddl
    assert "ALTER TABLE purchase_order_items ADD COLUMN source_line_number VARCHAR(100)" in ddl
    # Plus alembic_version and the three Gmail tables that 0019_mailbox drops again.
    assert ddl.count("CREATE TABLE ") == len(Base.metadata.tables) + 4
    for table_name in Base.metadata.tables:
        assert f"CREATE TABLE {table_name} (" in ddl
    for table_name in ("gmail_messages", "gmail_sync_runs", "gmail_connections"):
        assert f"DROP TABLE {table_name}" in ddl
    assert "ALTER TABLE source_documents DROP COLUMN gmail_message_record_id" in ddl
    assert "ALTER TABLE processing_jobs DROP COLUMN gmail_message_record_id" in ddl
    assert "ALTER TABLE outbound_emails ADD COLUMN in_reply_to VARCHAR(998)" in ddl
    assert "ON DELETE RESTRICT" in ddl
    assert "ON DELETE CASCADE" in ddl
    assert "DATETIME(6)" in ddl
    assert "ON UPDATE CURRENT_TIMESTAMP(6)" in ddl
    assert "DEFAULT 'CURRENT_TIMESTAMP(6)'" not in ddl
    assert "UNCERTAIN" not in ddl
    assert "ADD COLUMN sender_email" in ddl
    assert "ADD COLUMN email_subject" in ddl
    assert "ADD COLUMN next_page_token" in ddl
    assert "ADD COLUMN reference VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin" in ddl
    assert "CONSTRAINT uq_pr_reference UNIQUE (reference)" in ddl
    assert "SET currency = 'INR', updated_at = updated_at" in ddl
    assert "COLLATE ascii_bin NOT NULL DEFAULT 'INR'" in ddl
    assert "ck_po_requests_pr_currency CHECK (currency = 'INR')" in ddl
    assert "ck_purchase_orders_po_currency CHECK (currency = 'INR')" in ddl
    assert "ALTER TABLE purchase_order_items ADD COLUMN product_id BIGINT UNSIGNED" in ddl
    assert "SET poi.product_id = plc.product_id" in ddl
    assert "ALTER TABLE purchase_order_items MODIFY product_id BIGINT UNSIGNED NOT NULL" in ddl
    assert "ALTER TABLE purchase_order_items MODIFY unit_price DECIMAL(18, 4) NOT NULL" in ddl
    assert "ALTER TABLE purchase_orders MODIFY customer_id BIGINT UNSIGNED NOT NULL" in ddl
    assert "ALTER TABLE purchase_orders MODIFY ship_to_address_id BIGINT UNSIGNED NOT NULL" in ddl
    assert "CREATE INDEX idx_poi_product ON purchase_order_items (product_id)" in ddl
    assert "ALTER TABLE po_line_checks ADD COLUMN unit_status VARCHAR(16) NOT NULL DEFAULT 'NOT_CHECKED'" in ddl
    assert "ALTER TABLE po_line_resolutions ADD COLUMN unit_conversion JSON" in ddl
    assert "'CONFIRM_CONVERSION'" in ddl
    assert "ck_po_line_checks_plc_unit CHECK (unit_status IN ('MATCH', 'MISMATCH', 'NOT_CHECKED'))" in ddl
    assert "'BELOW_ONE_SHIPPER', 'UNIT_MISMATCH', 'NEW_CUSTOMER', 'NEW_ADDRESS'" in ddl
    assert "ALTER TABLE purchase_order_items ADD COLUMN planning_uom VARCHAR(40)" in ddl
    assert "ALTER TABLE purchase_order_items ADD COLUMN shipper_size_snapshot INTEGER UNSIGNED" in ddl
    assert "ADD CONSTRAINT uq_poi_id_order UNIQUE (id, purchase_order_id)" in ddl
    assert "REFERENCES delivery_plans (id, purchase_order_id) ON DELETE RESTRICT" in ddl
    assert "REFERENCES planned_deliveries (id, purchase_order_id) ON DELETE RESTRICT" in ddl
    assert "REFERENCES purchase_order_items (id, purchase_order_id) ON DELETE RESTRICT" in ddl
    assert (
        "ADD CONSTRAINT fk_purchase_order_items_product_id_products FOREIGN KEY(product_id) "
        "REFERENCES products (id) ON DELETE RESTRICT"
    ) in ddl


def test_initial_migration_has_reverse_downgrade() -> None:
    config = Config(str(ROOT / "alembic.ini"))
    script = ScriptDirectory.from_config(config)
    revision = script.get_current_head()
    assert revision == "0028_line_notes"
    assert script.get_revision("0028_line_notes").down_revision == "0027_app_settings"
    assert script.get_revision("0027_app_settings").down_revision == "0026_source_line_number"
    assert script.get_revision("0026_source_line_number").down_revision == "0025_raw_ai_response"
    assert script.get_revision("0025_raw_ai_response").down_revision == "0024_product_image_urls"
    assert script.get_revision("0024_product_image_urls").down_revision == "0023_convert_to_our_unit"
    assert script.get_revision("0023_convert_to_our_unit").down_revision == "0022_missing_unit"
    assert script.get_revision("0022_missing_unit").down_revision == "0021_our_price_and_tax_only"
    assert script.get_revision("0021_our_price_and_tax_only").down_revision == "0020_email_html"
    assert script.get_revision("0020_email_html").down_revision == "0019_mailbox"
    assert script.get_revision("0019_mailbox").down_revision == "0018_line_tax_totals"
    assert script.get_revision("0018_line_tax_totals").down_revision == "0017_product_images"
    assert script.get_revision("0017_product_images").down_revision == "0015_po_unit_conversion"
    assert script.get_revision("0015_po_unit_conversion").down_revision == "0014_unit_conversions"
    assert script.get_revision("0014_unit_conversions").down_revision == "0013_delivery_plans"
    assert script.get_revision("0013_delivery_plans").down_revision == "0012_line_unit_check"
    assert script.get_revision("0012_line_unit_check").down_revision == "0011_order_product_links"
    assert script.get_revision("0011_order_product_links").down_revision == "0010_customer_master"
    assert script.get_revision("0010_customer_master").down_revision == "0009_outbound_emails"
    assert script.get_revision("0009_outbound_emails").down_revision == "0008_po_line_resolutions"
    assert script.get_revision("0008_po_line_resolutions").down_revision == "0007_po_line_checks"
    assert script.get_revision("0007_po_line_checks").down_revision == "0006_product_master"
    assert script.get_revision("0006_product_master").down_revision == "0005_contact_intake"
    assert script.get_revision("0005_contact_intake").down_revision == "0004_random_request_references"
    assert script.get_revision("0004_random_request_references").down_revision == "0003_fixed_inr_currency"
    assert script.get_revision("0003_fixed_inr_currency").down_revision == "0002_gmail_document_metadata"
    assert script.get_revision("0002_gmail_document_metadata").down_revision == "0001_initial_schema"
    assert script.get_revision("0001_initial_schema").down_revision is None


@pytest.mark.skipif(not os.getenv("TEST_MYSQL_URL"), reason="Set TEST_MYSQL_URL to a disposable MySQL test DB")
def test_live_mysql_upgrade_downgrade_and_constraints(monkeypatch: pytest.MonkeyPatch) -> None:
    url = os.environ["TEST_MYSQL_URL"]
    name = urlsplit(url).path.strip("/").split("?")[0]
    if not name.endswith("_test"):
        pytest.fail("TEST_MYSQL_URL must target a database name ending in _test")
    engine = create_engine(url)
    inspector = inspect(engine)
    assert not set(Base.metadata.tables).intersection(inspector.get_table_names()), "Test database must start empty."
    config = Config(str(ROOT / "alembic.ini"))
    monkeypatch.setenv("APP_DATABASE_URL", url)
    try:
        command.upgrade(config, "0002_gmail_document_metadata")
        metadata = MetaData()
        metadata.reflect(engine)
        documents = metadata.tables["source_documents"]
        requests = metadata.tables["po_requests"]
        orders = metadata.tables["purchase_orders"]
        stamp = datetime(2020, 1, 2, 3, 4, 5, 123456)
        with engine.begin() as connection:
            for index, currency in enumerate(("USD", None, "inr", "INR"), start=1):
                connection.execute(documents.insert().values(id=index, source="UPLOAD", received_at=stamp))
                values = {
                    "id": index,
                    "currency": currency,
                    "po_number": f"PO-{index}",
                    "po_date": stamp.date(),
                    "buyer_name": "Buyer",
                    "supplier_name": "Supplier",
                    "subtotal": Decimal("9007199254740993.01"),
                    "discount_amount": Decimal("10.00"),
                    "tax_amount": Decimal("20.00"),
                    "tax_rate": Decimal("18.1234"),
                    "grand_total": Decimal("9007199254740993.11"),
                    "created_at": stamp,
                    "updated_at": stamp,
                }
                connection.execute(requests.insert().values(**values, source_document_id=index))
                connection.execute(orders.insert().values(**values, source_request_id=index, accepted_at=stamp))
                for item_table, parent in (
                    ("po_request_items", "request_id"),
                    ("purchase_order_items", "purchase_order_id"),
                ):
                    connection.execute(
                        metadata.tables[item_table]
                        .insert()
                        .values(
                            **{parent: index},
                            line_number=1,
                            description="Item",
                            quantity=Decimal("5.000"),
                            unit_price=Decimal("123.4567"),
                            line_amount=Decimal("617.28"),
                        )
                    )

        def snapshot():
            with engine.connect() as connection:
                return {
                    name: [dict(row) for row in connection.execute(select(metadata.tables[name])).mappings()]
                    for name in ("po_requests", "purchase_orders", "po_request_items", "purchase_order_items")
                }

        before = snapshot()
        # Legacy orders have no customer or product yet; 0011 is exercised once they are linked, below.
        command.upgrade(config, "0010_customer_master")
        after = snapshot()
        with engine.connect() as connection:
            references = connection.scalars(text("SELECT reference FROM po_requests ORDER BY id")).all()
        assert len(references) == len(set(references)) == 4
        assert all(reference.startswith("REQ-") and len(reference) == 16 for reference in references)
        reference_column = next(c for c in inspect(engine).get_columns("po_requests") if c["name"] == "reference")
        assert not reference_column["nullable"]
        with pytest.raises(DBAPIError) as error, engine.begin() as connection:
            connection.execute(
                text("UPDATE po_requests SET reference=:reference WHERE id=2"), {"reference": references[0]}
            )
        assert error.value.orig is not None
        assert error.value.orig.args[0] == 1062
        for name in before:
            for old, new in zip(before[name], after[name], strict=True):
                if "currency" in old:
                    old["currency"] = "INR"
                assert new == old  # Every amount, item, identity and audit timestamp survives.
        inspector = inspect(engine)
        assert (set(Base.metadata.tables) - DELIVERY_TABLES - CONVERSION_TABLES).issubset(inspector.get_table_names())
        assert len(inspector.get_columns("purchase_orders")) == len(Base.metadata.tables["purchase_orders"].c)
        for table in ("po_requests", "purchase_orders"):
            column = next(c for c in inspector.get_columns(table) if c["name"] == "currency")
            assert not column["nullable"]
            assert column["default"] == "'INR'"
            with engine.connect() as connection:
                assert (
                    connection.scalar(
                        text(
                            "SELECT COLLATION_NAME FROM information_schema.COLUMNS "
                            "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=:table "
                            "AND COLUMN_NAME='currency'"
                        ),
                        {"table": table},
                    )
                    == "ascii_bin"
                )
            for unsupported in ("USD", "inr", None):
                with pytest.raises(DBAPIError) as error, engine.begin() as connection:
                    connection.execute(
                        text(f"UPDATE {table} SET currency=:currency WHERE id=1"), {"currency": unsupported}
                    )
                assert error.value.orig is not None
                assert error.value.orig.args[0] in (1048, 3819)
        with engine.begin() as connection:
            connection.execute(documents.insert().values(id=5, source="UPLOAD", received_at=stamp))
            connection.execute(
                text("INSERT INTO po_requests (id, source_document_id, reference) VALUES (5, 5, 'REQ-7K9M2X8P4Q6D')")
            )
            connection.execute(
                orders.insert().values(
                    id=5,
                    source_request_id=5,
                    po_number="DEFAULT",
                    po_date=stamp.date(),
                    buyer_name="Buyer",
                    supplier_name="Supplier",
                    accepted_at=stamp,
                )
            )
            for table in ("po_requests", "purchase_orders"):
                assert connection.scalar(text(f"SELECT currency FROM {table} WHERE id=5")) == "INR"
        command.downgrade(config, "0002_gmail_document_metadata")
        with engine.begin() as connection:
            for table in ("po_requests", "purchase_orders"):
                connection.execute(text(f"UPDATE {table} SET currency='USD' WHERE id=1"))
        command.upgrade(config, "0010_customer_master")

        def order_product_columns():
            return [c["name"] for c in inspect(engine).get_columns("purchase_order_items") if c["name"] == "product_id"]

        # 0011 never guesses: incomplete orders are named and the schema is left untouched.
        with pytest.raises(RuntimeError, match=r"order 1 \(PO-1\) line 1: no matched product") as refused:
            command.upgrade(config, "head")
        assert "order 5 (DEFAULT): no customer" in str(refused.value)
        assert order_product_columns() == []
        with engine.begin() as connection:
            connection.execute(
                text(
                    "INSERT INTO products (id, sku, name, uom, shipper_size, list_price) "
                    "VALUES (1, 'HC-1N', 'Hair Color', 'pieces', 1, 245)"
                )
            )
            connection.execute(text("INSERT INTO customers (id, name) VALUES (1, 'Buyer')"))
            connection.execute(
                text("INSERT INTO customer_addresses (id, customer_id, address) VALUES (1, 1, 'Peenya')")
            )
            connection.execute(text("UPDATE purchase_orders SET customer_id = 1, ship_to_address_id = 1"))
            connection.execute(
                text(
                    "INSERT INTO po_line_checks (request_item_id, product_id, product_match_status, price_status, "
                    "quantity_status, checked_at) SELECT id, 1, 'MATCHED', 'MATCH', 'FULL_SHIPPERS', :stamp "
                    "FROM po_request_items"
                ),
                {"stamp": stamp},
            )
        command.upgrade(config, "0015_po_unit_conversion")
        with engine.begin() as connection:
            connection.execute(text("INSERT INTO delivery_plans (id, purchase_order_id) VALUES (1, 1)"))
            connection.execute(
                text(
                    "INSERT INTO planned_deliveries (id, plan_id, purchase_order_id, sequence_no, notes) "
                    "VALUES (1, 1, 1, 1, 'Existing shipment')"
                )
            )
        command.upgrade(config, "head")
        assert (DELIVERY_TABLES | CONVERSION_TABLES).issubset(inspect(engine).get_table_names())
        with engine.begin() as connection:
            assert connection.execute(text("SELECT notes FROM planned_deliveries WHERE id = 1")).one() == (
                "Existing shipment",
            )
            connection.execute(text("DELETE FROM planned_deliveries WHERE id = 1"))
            connection.execute(text("DELETE FROM delivery_plans WHERE id = 1"))
        with engine.connect() as connection:
            assert connection.scalars(text("SELECT DISTINCT product_id FROM purchase_order_items")).all() == [1]
            assert (
                connection.execute(
                    text("SELECT planning_uom, shipper_size_snapshot, packing_policy FROM purchase_order_items")
                ).all()
                == [(None, None, None)] * 4
            )
        for table, column in (
            ("purchase_order_items", "product_id"),
            ("purchase_order_items", "unit_price"),
            ("purchase_orders", "customer_id"),
            ("purchase_orders", "ship_to_address_id"),
        ):
            assert not next(c for c in inspect(engine).get_columns(table) if c["name"] == column)["nullable"]
        with pytest.raises(DBAPIError) as error, engine.begin() as connection:
            connection.execute(text("DELETE FROM products WHERE id = 1"))
        assert error.value.orig is not None
        assert error.value.orig.args[0] == 1451  # Restricted by the order lines.
        # Validate the order-scoped foreign keys and nullable packing-basis check in the actual migration.
        with engine.connect() as connection, connection.begin() as transaction:
            connection.execute(text("INSERT INTO delivery_plans (id, purchase_order_id) VALUES (1, 1)"))
            connection.execute(
                text("INSERT INTO planned_deliveries (id, plan_id, purchase_order_id, sequence_no) VALUES (1, 1, 1, 1)")
            )
            add_allocation = text(
                "INSERT INTO planned_delivery_items (planned_delivery_id, purchase_order_id, purchase_order_item_id, "
                "quantity) SELECT 1, :delivery_order_id, id, 1 FROM purchase_order_items "
                "WHERE purchase_order_id = :item_order_id"
            )
            connection.execute(add_allocation, {"delivery_order_id": 1, "item_order_id": 1})
            for delivery_order_id, item_order_id in ((1, 2), (2, 2)):
                with pytest.raises(DBAPIError) as error:
                    connection.execute(
                        add_allocation, {"delivery_order_id": delivery_order_id, "item_order_id": item_order_id}
                    )
                assert error.value.orig.args[0] == 1452
            with pytest.raises(DBAPIError) as error:
                connection.execute(text("UPDATE purchase_order_items SET planning_uom = 'EA' WHERE id = 1"))
            assert error.value.orig.args[0] == 3819
            transaction.rollback()
        command.downgrade(config, "0010_customer_master")
        assert order_product_columns() == []
        assert (DELIVERY_TABLES | CONVERSION_TABLES).isdisjoint(inspect(engine).get_table_names())
        command.upgrade(config, "head")
        with engine.connect() as connection:
            assert connection.scalars(text("SELECT DISTINCT product_id FROM purchase_order_items")).all() == [1]
    finally:
        command.downgrade(config, "base")
        engine.dispose()
