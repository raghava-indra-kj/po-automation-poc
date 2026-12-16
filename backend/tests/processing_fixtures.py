"""SQLite test-only schema adaptation; MySQL schema/migrations remain authoritative."""

import json
import sqlite3
from collections.abc import Generator
from contextlib import contextmanager
from datetime import datetime
from decimal import Decimal
from pathlib import Path

from sqlalchemy import DefaultClause, Integer, MetaData, create_engine, event, text
from sqlalchemy.engine import Connection, Engine
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool
from sqlalchemy.sql.functions import current_timestamp

import po_automation.infra.database.models  # noqa: F401
from po_automation.features.products.contracts import ProductInput
from po_automation.infra.database.base import Base
from po_automation.infra.database.models.customers import Customer, CustomerAddress
from po_automation.infra.database.models.documents import SourceDocument
from po_automation.infra.database.models.mail import MailMessage, MailSyncRun
from po_automation.infra.database.models.products import Product


def sample_product_inputs() -> tuple[ProductInput, ...]:
    """Read the review JSON explicitly for sample-order tests, never at app startup or reset."""
    source = Path(__file__).resolve().parents[1] / "seeds/products.json"
    products = []
    for record in json.loads(source.read_text(encoding="utf-8"))["products"]:
        body = {key: value for key, value in record.items() if key != "imageUrl"}
        body["listPrice"] = body.pop("unitPrice")
        products.append(ProductInput.model_validate(body))
    return tuple(products)


@compiles(current_timestamp, "sqlite")
def compile_current_timestamp_sqlite(_element: current_timestamp, _compiler: object, **_kwargs: object) -> str:
    return "CURRENT_TIMESTAMP"


def processing_test_database(path: Path | None = None) -> tuple[Engine, sessionmaker[Session]]:
    """Create a SQLite surrogate with original model columns, FKs and CHECKs.

    The production columns use BIGINT AUTO_INCREMENT and MySQL CURRENT_TIMESTAMP(6),
    which SQLite cannot represent exactly. Only these two DDL aspects are
    adapted for offline behavioral tests; the ORM mappings are not modified.
    """
    if path is None:
        engine = create_engine(
            "sqlite+pysqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
    else:
        engine = create_engine(f"sqlite+pysqlite:///{path}", connect_args={"check_same_thread": False})

    @event.listens_for(engine, "connect")
    def enable_foreign_keys(connection: sqlite3.Connection, _: object) -> None:
        connection.execute("PRAGMA foreign_keys=ON")
        for name in ("utf8mb4_bin", "ascii_bin"):
            connection.create_collation(name, lambda left, right: (left > right) - (left < right))
        connection.isolation_level = None

    @event.listens_for(engine, "begin")
    def begin_transaction(connection: Connection) -> None:
        connection.exec_driver_sql("BEGIN")

    metadata = MetaData()
    for original in Base.metadata.sorted_tables:
        cloned = original.to_metadata(metadata)
        for column in cloned.c:
            if column.primary_key and column.name == "id":
                column.type = Integer()
            if isinstance(column.server_default, DefaultClause) and "CURRENT_TIMESTAMP(6)" in str(
                column.server_default.arg
            ):
                column.server_default = DefaultClause(text("CURRENT_TIMESTAMP"))
    metadata.create_all(engine)
    return engine, sessionmaker(bind=engine, expire_on_commit=False, autoflush=False)


@contextmanager
def seeded_document(factory: sessionmaker[Session], *, source: str = "UPLOAD") -> Generator[int]:
    """Create an actual source document row, satisfying the source FK."""
    with factory.begin() as session:
        document = SourceDocument(
            source=source,
            original_filename="test.pdf",
            mime_type="application/pdf",
            file_size_bytes=100,
            storage_key="tests/dummy.pdf",
            received_at=datetime(2026, 1, 1),
        )
        session.add(document)
        session.flush()
        document_id = document.id
    yield document_id


def create_mail_message(factory: sessionmaker[Session]) -> int:
    with factory.begin() as session:
        run = MailSyncRun(mailbox="orders@example.com", folder="INBOX")
        session.add(run)
        session.flush()
        message = MailMessage(
            first_seen_sync_run_id=run.id, mailbox="orders@example.com", folder="INBOX", uid_validity=1, uid=1
        )
        session.add(message)
        session.flush()
        return message.id


def seed_sample_master_data(factory: sessionmaker[Session]) -> None:
    """Products and a customer matching the sample PO exactly, so its lines and customer raise no issues.

    Acceptance is refused while a request has blocking issues; tests about other behaviour start clean.
    """
    with factory.begin() as session:
        session.add_all(
            [
                Product(
                    sku="HC-1N",
                    name="Hair Color 1N",
                    uom="pieces",
                    shipper_size=1,
                    list_price=Decimal("245"),
                    tax_rate=Decimal("18"),
                ),
                Product(
                    sku="DEV-20",
                    name="Developer",
                    uom="L",
                    shipper_size=1,
                    list_price=Decimal("300"),
                    tax_rate=Decimal("18"),
                ),
            ]
        )
        customer = Customer(name="Demo Salons")
        session.add(customer)
        session.flush()
        session.add(CustomerAddress(customer_id=customer.id, name="Warehouse", address="Peenya", is_default=True))
