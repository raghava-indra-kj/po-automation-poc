"""Alembic configuration using the same APP_DATABASE_URL as FastAPI."""

from logging.config import fileConfig

from sqlalchemy import engine_from_config, pool

import po_automation.infra.database.models  # noqa: F401 (register ORM mappings)
from alembic import context
from po_automation.config import load_settings
from po_automation.infra.database.base import Base

config = context.config
if config.config_file_name and config.get_section("loggers"):
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def get_url() -> str:
    """Require explicit MySQL configuration rather than silently using SQLite."""
    settings = load_settings()
    if settings.database_url is None:
        raise RuntimeError("APP_DATABASE_URL is required for Alembic migrations.")
    url = settings.database_url.get_secret_value()
    if not url.startswith("mysql+pymysql://"):
        raise RuntimeError("APP_DATABASE_URL must use mysql+pymysql://.")
    return url


def run_migrations_offline() -> None:
    context.configure(
        url=get_url(),
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    # Build an engine only when Alembic actually runs, so app import stays cheap.
    engine = engine_from_config(
        {"sqlalchemy.url": get_url()},
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
        pool_pre_ping=True,
    )
    try:
        with engine.connect() as connection:
            context.configure(connection=connection, target_metadata=target_metadata, compare_type=True)
            with context.begin_transaction():
                context.run_migrations()
    finally:
        engine.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
