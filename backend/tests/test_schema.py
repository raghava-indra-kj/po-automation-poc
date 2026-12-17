"""Schema contract tests that do not require a running database."""

from sqlalchemy import CheckConstraint, UniqueConstraint
from sqlalchemy.dialects import mysql
from sqlalchemy.orm import configure_mappers
from sqlalchemy.schema import CreateTable, DefaultClause
from sqlalchemy.sql.schema import ScalarElementColumnDefault

from po_automation.infra.database.base import Base

EXPECTED_TABLES = {
    "app_settings",
    "contact_submissions",
    "contact_submission_limits",
    "mail_sync_runs",
    "mail_messages",
    "source_documents",
    "processing_jobs",
    "processing_attempts",
    "po_requests",
    "po_request_items",
    "purchase_orders",
    "purchase_order_items",
    "delivery_plans",
    "planned_deliveries",
    "planned_delivery_items",
    "products",
    "product_discount_slabs",
    "product_unit_conversions",
    "po_line_checks",
    "po_line_resolutions",
    "outbound_emails",
    "customers",
    "customer_addresses",
}

HEADER_FIELDS = {
    "po_number",
    "po_date",
    "currency",
    "buyer_name",
    "buyer_address",
    "buyer_gstin",
    "supplier_name",
    "supplier_address",
    "supplier_gstin",
    "bill_to_name",
    "bill_to_address",
    "ship_to_name",
    "ship_to_address",
    "subtotal",
    "tax_amount",
    "grand_total",
    "requested_delivery_date",
    "delivery_instructions",
    "payment_terms",
    "notes",
}

ITEM_FIELDS = {
    "line_number",
    "source_line_number",
    "notes",
    "product_code",
    "description",
    "hsn_code",
    "quantity",
    "uom",
    "unit_price",
    "tax_rate",
    "line_amount",
}


def test_tables_registered_and_mapper_relationships_resolve() -> None:
    assert set(Base.metadata.tables) == EXPECTED_TABLES
    configure_mappers()


def test_fixed_header_and_item_shapes_agree_between_draft_and_confirmed() -> None:
    requests = set(Base.metadata.tables["po_requests"].c.keys())
    confirmed = set(Base.metadata.tables["purchase_orders"].c.keys())
    draft_items = set(Base.metadata.tables["po_request_items"].c.keys())
    confirmed_items = set(Base.metadata.tables["purchase_order_items"].c.keys())

    assert len(HEADER_FIELDS) == 20
    assert len(ITEM_FIELDS) == 11
    assert HEADER_FIELDS.issubset(requests)
    assert HEADER_FIELDS.issubset(confirmed)
    assert ITEM_FIELDS.issubset(draft_items)
    assert ITEM_FIELDS.issubset(confirmed_items)
    assert draft_items - {"id", "request_id", "printed_line_amount"} == ITEM_FIELDS
    assert confirmed_items - {"id", "purchase_order_id", "product_id"} == ITEM_FIELDS | {
        "planning_uom",
        "shipper_size_snapshot",
        "packing_policy",
    }


def test_accepted_required_fields_enforced_by_database() -> None:
    for name in ("po_number", "po_date", "buyer_name", "supplier_name"):
        assert Base.metadata.tables["po_requests"].c[name].nullable
        assert not Base.metadata.tables["purchase_orders"].c[name].nullable
    assert Base.metadata.tables["po_request_items"].c.description.nullable
    assert Base.metadata.tables["po_request_items"].c.quantity.nullable
    assert not Base.metadata.tables["purchase_order_items"].c.description.nullable
    assert not Base.metadata.tables["purchase_order_items"].c.quantity.nullable
    # Acceptance requires a matched product, a price and a linked customer and address.
    assert Base.metadata.tables["po_request_items"].c.unit_price.nullable
    assert not Base.metadata.tables["purchase_order_items"].c.unit_price.nullable
    assert not Base.metadata.tables["purchase_order_items"].c.product_id.nullable
    for name in ("customer_id", "ship_to_address_id"):
        assert Base.metadata.tables["po_requests"].c[name].nullable
        assert not Base.metadata.tables["purchase_orders"].c[name].nullable


def test_currency_has_inr_default_and_case_sensitive_database_constraint() -> None:
    for name in ("po_requests", "purchase_orders"):
        table = Base.metadata.tables[name]
        assert not table.c.currency.nullable
        assert isinstance(table.c.currency.default, ScalarElementColumnDefault)
        assert isinstance(table.c.currency.server_default, DefaultClause)
        assert table.c.currency.default.arg == "INR"
        assert table.c.currency.server_default.arg == "INR"
        ddl = str(CreateTable(table).compile(dialect=mysql.dialect()))
        assert "CHAR(3) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'INR'" in ddl
        assert "CHECK (currency = 'INR')" in ddl


def test_document_classification_has_only_two_outcomes() -> None:
    checks = " ".join(
        item.sqltext.text
        for item in Base.metadata.tables["source_documents"].constraints
        if isinstance(item, CheckConstraint)
    )
    assert "classification IN ('PO', 'NOT_PO')" in checks
    assert "UNCERTAIN" not in checks
    assert Base.metadata.tables["source_documents"].c.classification.nullable  # pending until classification succeeds


def test_jobs_enforce_subject_and_uniqueness() -> None:
    constraints = Base.metadata.tables["processing_jobs"].constraints
    checks = " ".join(c.sqltext.text for c in constraints if isinstance(c, CheckConstraint))
    uniques = {tuple(c.columns.keys()) for c in constraints if isinstance(c, UniqueConstraint)}
    assert "FETCH_MESSAGE" in checks and "DOWNLOAD" in checks
    assert "IDENTIFY" in checks and "EXTRACT" in checks
    assert ("mail_message_id", "stage") in uniques
    assert ("source_document_id", "stage") in uniques
    attempt_uniques = {
        tuple(c.columns.keys())
        for c in Base.metadata.tables["processing_attempts"].constraints
        if isinstance(c, UniqueConstraint)
    }
    assert ("job_id", "attempt_number") in attempt_uniques


def test_mysql_types_and_precision() -> None:
    dialect = mysql.dialect()
    for name in EXPECTED_TABLES - {"app_settings"}:
        ddl = str(CreateTable(Base.metadata.tables[name]).compile(dialect=dialect))
        assert "BIGINT UNSIGNED" in ddl
        assert "ENGINE=InnoDB" in ddl
        assert "DATETIME(6)" in ddl or name.endswith("_items")
        assert "DEFAULT 'CURRENT_TIMESTAMP(6)'" not in ddl
    settings = Base.metadata.tables["app_settings"]
    assert tuple(settings.primary_key.columns.keys()) == ("key",)
    assert str(settings.c.key.type.compile(dialect=dialect)) == "VARCHAR(64)"
    assert str(settings.c.value.type.compile(dialect=dialect)) == "VARCHAR(128)"
    assert "CHAR(3)" in str(CreateTable(Base.metadata.tables["purchase_orders"]).compile(dialect=dialect))
    assert "DECIMAL(18, 4)" in str(CreateTable(Base.metadata.tables["purchase_order_items"]).compile(dialect=dialect))
    assert "CHAR(64) CHARACTER SET ascii COLLATE ascii_bin" in str(
        CreateTable(Base.metadata.tables["source_documents"]).compile(dialect=dialect)
    )


def test_relationship_delete_policies() -> None:
    actual = {
        (fk.parent.table.name, fk.parent.name, fk.column.table.name): fk.ondelete
        for table in Base.metadata.tables.values()
        for fk in table.foreign_keys
    }
    assert actual == {
        ("contact_submissions", "source_document_id", "source_documents"): "CASCADE",
        ("mail_messages", "first_seen_sync_run_id", "mail_sync_runs"): "RESTRICT",
        ("source_documents", "mail_message_id", "mail_messages"): "CASCADE",
        ("processing_jobs", "mail_message_id", "mail_messages"): "CASCADE",
        ("processing_jobs", "source_document_id", "source_documents"): "CASCADE",
        ("processing_attempts", "job_id", "processing_jobs"): "CASCADE",
        ("po_requests", "source_document_id", "source_documents"): "RESTRICT",
        ("po_request_items", "request_id", "po_requests"): "CASCADE",
        ("purchase_orders", "source_request_id", "po_requests"): "RESTRICT",
        ("purchase_order_items", "purchase_order_id", "purchase_orders"): "CASCADE",
        ("purchase_order_items", "product_id", "products"): "RESTRICT",
        ("delivery_plans", "purchase_order_id", "purchase_orders"): "RESTRICT",
        ("planned_deliveries", "plan_id", "delivery_plans"): "RESTRICT",
        ("planned_deliveries", "purchase_order_id", "delivery_plans"): "RESTRICT",
        ("planned_delivery_items", "planned_delivery_id", "planned_deliveries"): "RESTRICT",
        ("planned_delivery_items", "purchase_order_id", "planned_deliveries"): "RESTRICT",
        ("planned_delivery_items", "purchase_order_item_id", "purchase_order_items"): "RESTRICT",
        ("planned_delivery_items", "purchase_order_id", "purchase_order_items"): "RESTRICT",
        ("product_discount_slabs", "product_id", "products"): "CASCADE",
        ("product_unit_conversions", "product_id", "products"): "CASCADE",
        ("po_line_checks", "request_item_id", "po_request_items"): "CASCADE",
        ("po_line_checks", "product_id", "products"): "SET NULL",
        ("po_line_resolutions", "request_id", "po_requests"): "CASCADE",
        ("outbound_emails", "request_id", "po_requests"): "CASCADE",
        ("customer_addresses", "customer_id", "customers"): "CASCADE",
        ("po_requests", "customer_id", "customers"): "RESTRICT",
        ("po_requests", "ship_to_address_id", "customer_addresses"): "RESTRICT",
        ("purchase_orders", "customer_id", "customers"): "RESTRICT",
        ("purchase_orders", "ship_to_address_id", "customer_addresses"): "RESTRICT",
    }


def test_mysql_constraint_identifiers_under_64_characters() -> None:
    for table in Base.metadata.tables.values():
        for constraint in table.constraints:
            assert constraint.name is None or len(str(constraint.name)) <= 64
        for index in table.indexes:
            assert index.name is not None
            assert len(index.name) <= 64
