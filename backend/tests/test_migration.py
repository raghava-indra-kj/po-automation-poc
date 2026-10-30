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
    assert ddl.count("CREATE TABLE ") == len(Base.metadata.tables) + 1
    for table_name in Base.metadata.tables:
        assert f"CREATE TABLE {table_name} (" in ddl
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


def test_initial_migration_has_reverse_downgrade() -> None:
    config = Config(str(ROOT / "alembic.ini"))
    script = ScriptDirectory.from_config(config)
    revision = script.get_current_head()
    assert revision == "0010_customer_master"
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
        command.upgrade(config, "head")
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
        assert set(Base.metadata.tables).issubset(set(inspector.get_table_names()))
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
        command.upgrade(config, "head")
    finally:
        command.downgrade(config, "base")
        engine.dispose()
