"""Declarative metadata, identifiers, and timestamp conventions."""

from datetime import datetime

from sqlalchemy import BigInteger, DateTime, MetaData, func, literal_column, text
from sqlalchemy.dialects import mysql
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

# Use unsigned BIGINT on MySQL; the SQLite variant only facilitates fast model tests.
ID_TYPE = BigInteger().with_variant(mysql.BIGINT(unsigned=True), "mysql")
UNSIGNED_BIGINT = mysql.BIGINT(unsigned=True)
UTC_DATETIME = DateTime(timezone=False).with_variant(mysql.DATETIME(fsp=6), "mysql")
UNSIGNED_INT = mysql.INTEGER(unsigned=True)
UNSIGNED_SMALLINT = mysql.SMALLINT(unsigned=True)

NAMING_CONVENTION = {
    "ix": "ix_%(table_name)s_%(column_0_name)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)


class IdentifierMixin:
    id: Mapped[int] = mapped_column(ID_TYPE, primary_key=True, autoincrement=True)


class CreatedAtMixin:
    created_at: Mapped[datetime] = mapped_column(
        UTC_DATETIME, nullable=False, server_default=text("CURRENT_TIMESTAMP(6)")
    )


class TimestampsMixin(CreatedAtMixin):
    updated_at: Mapped[datetime] = mapped_column(
        UTC_DATETIME,
        nullable=False,
        server_default=text("CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)"),
        onupdate=func.current_timestamp(literal_column("6")),
    )
