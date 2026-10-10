"""Verify offline MySQL migrations and optionally exercise a disposable MySQL test database."""

import os
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlsplit

import pytest
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, inspect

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
    assert ddl.count("CREATE TABLE ") == 11  # 10 domain tables and Alembic's version table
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


def test_initial_migration_has_reverse_downgrade() -> None:
    config = Config(str(ROOT / "alembic.ini"))
    script = ScriptDirectory.from_config(config)
    revision = script.get_current_head()
    assert revision == "0002_gmail_document_metadata"
    assert script.get_revision(revision).down_revision == "0001_initial_schema"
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
        command.upgrade(config, "head")
        inspector = inspect(engine)
        assert set(Base.metadata.tables).issubset(set(inspector.get_table_names()))
        assert len(inspector.get_columns("purchase_orders")) == len(Base.metadata.tables["purchase_orders"].c)
    finally:
        command.downgrade(config, "base")
        engine.dispose()
