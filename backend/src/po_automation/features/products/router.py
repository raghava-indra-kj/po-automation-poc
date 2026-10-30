"""Product master HTTP API."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response, status
from fastapi import Path as APIPath

from ...api.errors import ApiException
from .contracts import ProductDetails, ProductInput, ProductList
from .service import ProductService

router = APIRouter(prefix="/products", tags=["products"])
ProductIdentifier = Annotated[int, APIPath(ge=1)]


def get_product_service(request: Request) -> ProductService:
    service: ProductService | None = getattr(request.app.state, "product_service", None)
    if service is None:
        raise ApiException(
            503, "Service unavailable", "MySQL product storage is not configured.", "products.unavailable"
        )
    return service


@router.get("", response_model=ProductList)
def list_products(
    service: Annotated[ProductService, Depends(get_product_service)],
    search: Annotated[str | None, Query(max_length=200)] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100, alias="pageSize")] = 20,
) -> ProductList:
    return service.list_products(search=search, page=page, page_size=page_size)


@router.get("/{product_id}", response_model=ProductDetails)
def get_product(
    product_id: ProductIdentifier,
    service: Annotated[ProductService, Depends(get_product_service)],
) -> ProductDetails:
    return service.get_product(product_id)


@router.post("", response_model=ProductDetails, status_code=status.HTTP_201_CREATED)
def create_product(
    body: ProductInput,
    service: Annotated[ProductService, Depends(get_product_service)],
) -> ProductDetails:
    return service.create_product(body)


@router.put("/{product_id}", response_model=ProductDetails)
def update_product(
    product_id: ProductIdentifier,
    body: ProductInput,
    service: Annotated[ProductService, Depends(get_product_service)],
) -> ProductDetails:
    return service.update_product(product_id, body)


@router.delete("/{product_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_product(
    product_id: ProductIdentifier,
    service: Annotated[ProductService, Depends(get_product_service)],
) -> Response:
    service.delete_product(product_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
