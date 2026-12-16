"""Offline database dependency, transaction and application compatibility checks."""

from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import create_engine, text

from po_automation.app import create_app
from po_automation.config import Settings
from po_automation.infra.database import session as database_module


def test_existing_application_starts_without_database_configuration() -> None:
    with TestClient(create_app(Settings(database_url=None))) as client:
        response = client.get("/health")
        assert response.status_code == 200
        assert response.json() == {"status": "ok"}


def test_settings_do_not_expose_database_password() -> None:
    settings = Settings(database_url=SecretStr("mysql+pymysql://alice:s3cret@localhost:3306/po_automation"))
    assert "s3cret" not in repr(settings)
    assert "s3cret" not in str(settings)


def test_database_rejects_unexpected_driver() -> None:
    with pytest.raises(ValueError, match="mysql\\+pymysql"):
        database_module.Database(SecretStr("sqlite:///data.sqlite"))


def test_unit_of_work_commit_rollback_and_dispose(monkeypatch: pytest.MonkeyPatch) -> None:
    # Inject SQLite only for transaction testing; production URLs remain MySQL-only.
    engine = create_engine("sqlite+pysqlite:///:memory:")
    factory = Mock(return_value=engine)
    monkeypatch.setattr(database_module, "create_engine", factory)
    database = database_module.Database(SecretStr("mysql+pymysql://tester:pwd@localhost/po_automation"))
    factory.assert_called_once()

    with database.session() as session:
        session.execute(text("CREATE TABLE test_items (id INTEGER PRIMARY KEY, name TEXT NOT NULL)"))
        session.execute(text("INSERT INTO test_items (id, name) VALUES (1, 'saved')"))

    with pytest.raises(RuntimeError, match="rollback"):
        with database.session() as session:
            session.execute(text("INSERT INTO test_items (id, name) VALUES (2, 'discarded')"))
            raise RuntimeError("rollback")

    with database.session() as session:
        rows = session.execute(text("SELECT id, name FROM test_items ORDER BY id")).all()
    assert rows == [(1, "saved")]
    database.dispose()
