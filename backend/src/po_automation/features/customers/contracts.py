"""Camel-case customer payloads and responses."""

from datetime import datetime
from typing import Self

from pydantic import Field, field_validator, model_validator

from ...api.schema import ApiSchema

MAX_ADDRESSES = 50


def _optional(value: str | None) -> str | None:
    return value.strip() or None if value is not None else None


class AddressInput(ApiSchema):
    """An address with an `id` updates that address; without one, a new address is added."""

    id: int | None = Field(default=None, ge=1)
    name: str | None = Field(default=None, max_length=255)
    address: str = Field(min_length=1, max_length=2000)
    city: str | None = Field(default=None, max_length=100)
    region: str | None = Field(default=None, max_length=100)
    postal_code: str | None = Field(default=None, max_length=20)
    is_default: bool = False

    @field_validator("name", "city", "region", "postal_code")
    @classmethod
    def optional_text(cls, value: str | None) -> str | None:
        return _optional(value)

    @field_validator("address")
    @classmethod
    def required_address(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("An address is required.")
        return stripped


class CustomerInput(ApiSchema):
    """A full customer with its complete address list; addresses left out are removed."""

    name: str = Field(min_length=1, max_length=255)
    gstin: str | None = Field(default=None, max_length=20)
    contact_email: str | None = Field(default=None, max_length=320)
    addresses: list[AddressInput] = Field(default_factory=list, max_length=MAX_ADDRESSES)

    @field_validator("name")
    @classmethod
    def required_name(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("A name is required.")
        return stripped

    @field_validator("gstin")
    @classmethod
    def normalized_gstin(cls, value: str | None) -> str | None:
        text = _optional(value)
        return text.upper() if text else None

    @field_validator("contact_email")
    @classmethod
    def normalized_email(cls, value: str | None) -> str | None:
        text = _optional(value)
        if text and ("@" not in text or any(character.isspace() for character in text)):
            raise ValueError("Enter a valid email address.")
        return text.lower() if text else None

    @model_validator(mode="after")
    def one_default_address(self) -> Self:
        if sum(address.is_default for address in self.addresses) > 1:
            raise ValueError("Only one address can be the default.")
        ids = [address.id for address in self.addresses if address.id is not None]
        if len(ids) != len(set(ids)):
            raise ValueError("Each address can appear only once.")
        return self


class Address(ApiSchema):
    id: int
    name: str | None
    address: str
    city: str | None
    region: str | None
    postal_code: str | None
    is_default: bool


class CustomerSummary(ApiSchema):
    id: int
    name: str
    gstin: str | None
    contact_email: str | None
    address_count: int
    updated_at: datetime


class CustomerList(ApiSchema):
    items: list[CustomerSummary]
    page: int
    page_size: int
    total: int
    total_pages: int


class CustomerDetails(ApiSchema):
    id: int
    name: str
    gstin: str | None
    contact_email: str | None
    addresses: list[Address]
    created_at: datetime
    updated_at: datetime


class CustomerLink(ApiSchema):
    """The customer a request or purchase order is linked to."""

    id: int
    name: str
    gstin: str | None
