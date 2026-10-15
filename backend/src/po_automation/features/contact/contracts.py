"""Bounded, validated public form data and safe staff-facing submission details."""

import re
from datetime import datetime
from typing import Literal

from pydantic import Field, field_validator

from ...api.schema import ApiSchema


class ContactForm(ApiSchema):
    first_name: str = Field(min_length=1, max_length=100)
    last_name: str = Field(min_length=1, max_length=100)
    email: str = Field(min_length=3, max_length=320)
    phone: str = Field(min_length=6, max_length=32)
    company_name: str = Field(min_length=1, max_length=255)
    message: str | None = Field(default=None, max_length=10000)

    @field_validator("*", mode="before")
    @classmethod
    def normalize_text(cls, value):
        if isinstance(value, str):
            value = value.strip()
            if any(ord(character) < 32 and character not in "\n\t\r" for character in value):
                raise ValueError("Invalid control character.")
        return value

    @field_validator("first_name", "last_name", "company_name")
    @classmethod
    def require_text(cls, value):
        if not value:
            raise ValueError("This field is required.")
        return value

    @field_validator("email")
    @classmethod
    def validate_email(cls, value):
        if not re.fullmatch(r"[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+", value):
            raise ValueError("Enter a valid email address.")
        return value

    @field_validator("phone")
    @classmethod
    def telephone(cls, value):
        if not re.fullmatch(r"\+?[0-9() .-]+", value) or not 6 <= len(re.sub(r"\D", "", value)) <= 15:
            raise ValueError("Enter a valid phone number.")
        return value


class ContactReceipt(ApiSchema):
    request_reference: str
    received_at: datetime
    status: Literal["RECEIVED"] = "RECEIVED"


class ContactDetails(ApiSchema):
    first_name: str
    last_name: str
    email: str
    phone: str
    company_name: str
    message: str | None
    submitted_at: datetime
