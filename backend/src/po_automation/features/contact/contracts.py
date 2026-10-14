"""Bounded, validated public form data and safe staff-facing submission details."""

import hashlib
import re
from datetime import datetime
from typing import Literal

from pydantic import Field, ValidationInfo, field_validator, model_validator

from ...api.schema import ApiSchema
from .catalog import contact_catalog, validate_choices

DEFAULT_PRIVACY_TEXT = "I agree to the use of my contact details and purchase order to process this request."


def privacy_version(text: str) -> str:
    return "2026-10-14." + hashlib.sha256(text.encode()).hexdigest()[:12]


PRIVACY_VERSION = privacy_version(DEFAULT_PRIVACY_TEXT)


class FormVersionChanged(ValueError):
    pass


class ContactForm(ApiSchema):
    first_name: str = Field(min_length=1, max_length=100)
    last_name: str = Field(min_length=1, max_length=100)
    business_email: str = Field(min_length=3, max_length=320)
    phone: str = Field(min_length=6, max_length=32)
    company_name: str = Field(min_length=1, max_length=255)
    street_address: str | None = Field(default=None, max_length=500)
    city: str | None = Field(default=None, max_length=100)
    postcode: str | None = Field(default=None, max_length=12)
    country: Literal["IN"] = "IN"
    department: str | None = Field(default=None, max_length=32)
    job_title: str | None = Field(default=None, max_length=32)
    organisation_size: str | None = Field(default=None, max_length=32)
    industry: str | None = Field(default=None, max_length=32)
    market_segment: str | None = Field(default=None, max_length=32)
    product_category: str | None = Field(default=None, max_length=32)
    product: str | None = Field(default=None, max_length=32)
    custom_product: str | None = Field(default=None, max_length=120)
    quantity: str | None = Field(default=None, max_length=120)
    message: str | None = Field(default=None, max_length=10000)
    privacy_accepted: bool = Field(strict=True)
    form_version: str = Field(max_length=32)
    privacy_version: str = Field(max_length=32)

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

    @field_validator("business_email")
    @classmethod
    def email(cls, value):
        if not re.fullmatch(r"[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+", value):
            raise ValueError("Enter a valid email address.")
        return value

    @field_validator("phone")
    @classmethod
    def telephone(cls, value):
        if not re.fullmatch(r"\+?[0-9() .-]+", value) or not 6 <= len(re.sub(r"\D", "", value)) <= 15:
            raise ValueError("Enter a valid phone number.")
        return value

    @model_validator(mode="after")
    def validate_form(self, info: ValidationInfo):
        if not self.privacy_accepted:
            raise ValueError("Please acknowledge how your details will be used.")
        if self.form_version != contact_catalog()["version"] or self.privacy_version != (info.context or {}).get(
            "privacy_version", PRIVACY_VERSION
        ):
            raise FormVersionChanged("The form has changed. Refresh the form and try again.")
        values = self.model_dump(by_alias=True)
        validate_choices(values)
        if self.custom_product and self.product:
            raise ValueError("Select a product or enter a product name.")
        return self


class ContactReceipt(ApiSchema):
    request_reference: str
    received_at: datetime
    status: Literal["RECEIVED"] = "RECEIVED"


class ContactDetails(ApiSchema):
    first_name: str
    last_name: str
    business_email: str
    phone: str
    company_name: str
    street_address: str | None
    city: str | None
    postcode: str | None
    country: str
    department: str | None
    job_title: str | None
    organisation_size: str | None
    industry: str | None
    market_segment: str | None
    product_category: str | None
    product: str | None
    quantity: str | None
    message: str | None
    submitted_at: datetime
