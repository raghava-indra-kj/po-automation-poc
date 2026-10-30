"""Camel-case product master payloads and responses."""

from datetime import datetime
from decimal import Decimal
from typing import Self

from pydantic import Field, field_validator, model_validator

from ...api.schema import ApiSchema

MAX_SHIPPER_SIZE = 4_294_967_295  # MySQL INT UNSIGNED


class DiscountSlabInput(ApiSchema):
    """An inclusive quantity range; a missing maximum means "and above"."""

    min_quantity: Decimal = Field(gt=0, max_digits=18, decimal_places=3)
    max_quantity: Decimal | None = Field(default=None, gt=0, max_digits=18, decimal_places=3)
    discount_pct: Decimal = Field(ge=0, le=100, max_digits=5, decimal_places=2)

    @model_validator(mode="after")
    def valid_range(self) -> Self:
        if self.max_quantity is not None and self.max_quantity < self.min_quantity:
            raise ValueError("The maximum quantity must not be less than the minimum quantity.")
        return self


class ProductInput(ApiSchema):
    """A full product with its complete slab list; saving replaces all existing slabs."""

    sku: str = Field(min_length=1, max_length=100)
    name: str = Field(min_length=1, max_length=255)
    uom: str = Field(min_length=1, max_length=40)
    shipper_size: int = Field(ge=1, le=MAX_SHIPPER_SIZE)
    list_price: Decimal = Field(ge=0, max_digits=18, decimal_places=4)
    discount_slabs: list[DiscountSlabInput] = Field(default_factory=list, max_length=50)

    @field_validator("sku", "name", "uom")
    @classmethod
    def required_text(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("A value is required.")
        return stripped

    @model_validator(mode="after")
    def slabs_do_not_overlap(self) -> Self:
        slabs = sorted(self.discount_slabs, key=lambda slab: slab.min_quantity)
        for previous, current in zip(slabs, slabs[1:], strict=False):
            if previous.max_quantity is None or current.min_quantity <= previous.max_quantity:
                raise ValueError("Discount slab quantity ranges must not overlap.")
        return self


class DiscountSlab(ApiSchema):
    id: int
    min_quantity: Decimal
    max_quantity: Decimal | None
    discount_pct: Decimal


class ProductSummary(ApiSchema):
    id: int
    sku: str
    name: str
    uom: str
    shipper_size: int
    list_price: Decimal
    updated_at: datetime


class ProductList(ApiSchema):
    items: list[ProductSummary]
    page: int
    page_size: int
    total: int
    total_pages: int


class ProductDetails(ProductSummary):
    discount_slabs: list[DiscountSlab]
    created_at: datetime
