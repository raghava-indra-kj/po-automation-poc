"""Validate the complete product JSON before opening an import transaction."""

from decimal import Decimal
from typing import Annotated, Self

from pydantic import Field, HttpUrl, UrlConstraints, ValidationError, model_validator

from ...api.errors import ApiException
from ...api.schema import ApiSchema
from .contracts import ProductInput

MAX_IMPORT_BYTES = 5 * 1024 * 1024


class ImportedProduct(ProductInput):
    list_price: Decimal = Field(alias="unitPrice", ge=0, max_digits=18, decimal_places=4)
    image_url: Annotated[HttpUrl, UrlConstraints(allowed_schemes=["https"], max_length=2048)] | None = None

    @model_validator(mode="after")
    def no_image_credentials(self) -> Self:
        if self.image_url and (self.image_url.username or self.image_url.password):
            raise ValueError("Image URLs must not include credentials.")
        return self


class ProductImport(ApiSchema):
    products: list[ImportedProduct] = Field(min_length=1, max_length=1000)

    @model_validator(mode="after")
    def unique_skus(self) -> Self:
        seen = set()
        for product in self.products:
            key = product.sku.lower()
            if key in seen:
                raise ValueError(f"Duplicate SKU in file: {product.sku}.")
            seen.add(key)
        return self


class ImportResult(ApiSchema):
    imported: int


def parse_product_import(content: bytes) -> ProductImport:
    try:
        return ProductImport.model_validate_json(content.decode("utf-8-sig"))
    except UnicodeDecodeError:
        detail = "Choose a JSON file saved as UTF-8."
    except ValidationError as exc:
        messages = []
        for error in exc.errors(include_input=False, include_url=False)[:5]:
            location = error["loc"]
            if len(location) >= 2 and location[0] == "products" and isinstance(location[1], int):
                field = ".".join(str(part) for part in location[2:])
                label = f"Product {location[1] + 1}" + (f" ({field})" if field else "")
            else:
                label = ".".join(str(part) for part in location) or "File"
            messages.append(f"{label}: {error['msg']}")
        detail = "Nothing was imported. " + " ".join(messages)
    raise ApiException(422, "Invalid products JSON", detail, "products.invalid_import")
