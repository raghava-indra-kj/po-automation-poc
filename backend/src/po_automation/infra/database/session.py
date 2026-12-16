"""Engine ownership, request-scoped transactions and safe MySQL configuration."""

from collections.abc import Generator
from contextlib import contextmanager

from fastapi import Request
from pydantic import SecretStr
from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker


class Database:
    """Own a pooled engine and provide a fresh unit-of-work session per operation."""

    def __init__(self, database_url: SecretStr) -> None:
        url = database_url.get_secret_value()
        if not url.startswith("mysql+pymysql://"):
            raise ValueError("APP_DATABASE_URL must use the mysql+pymysql:// driver.")
        # MySQL TIMESTAMP defaults use the connection time zone; enforce UTC.
        # Prevent bound SQL parameters (which may include PO data) from appearing
        # in driver exception messages or SQLAlchemy's diagnostic output.
        self.engine: Engine = create_engine(
            url,
            pool_pre_ping=True,
            pool_recycle=1800,
            hide_parameters=True,
            connect_args={"init_command": "SET time_zone = '+00:00'"},
        )
        self.session_factory = sessionmaker(bind=self.engine, expire_on_commit=False, autoflush=False)

    @contextmanager
    def session(self) -> Generator[Session]:
        """Commit on success, roll back on failure, and always release the connection."""
        with self.session_factory() as session:
            try:
                yield session
                session.commit()
            except BaseException:
                session.rollback()
                raise

    def dispose(self) -> None:
        self.engine.dispose()


def get_db_session(request: Request) -> Generator[Session]:
    """FastAPI dependency; absence of DB configuration is never treated as success."""
    database: Database | None = getattr(request.app.state, "database", None)
    if database is None:
        raise RuntimeError("MySQL is not configured. Set APP_DATABASE_URL.")
    with database.session() as session:
        yield session
