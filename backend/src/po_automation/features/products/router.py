"""Product master HTTP API."""

from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, Query, Request, Response, UploadFile, status
from fastapi import Path as APIPath
from pydantic import Json
from starlette.concurrency import run_in_threadpool

from ...api.errors import ApiException
from .contracts import ProductDetails, ProductInput, ProductList
from .images import MAX_IMAGE_BYTES
from .imports import MAX_IMPORT_BYTES, ImportResult, parse_product_import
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


@router.post("/import", response_model=ImportResult, status_code=status.HTTP_201_CREATED)
async def import_products(
    file: Annotated[UploadFile, File()],
    service: Annotated[ProductService, Depends(get_product_service)],
) -> ImportResult:
    try:
        if not (file.filename or "").lower().endswith(".json"):
            raise ApiException(415, "Unsupported file", "Choose a .json file.", "products.import_type")
        content = await file.read(MAX_IMPORT_BYTES + 1)
        if len(content) > MAX_IMPORT_BYTES:
            raise ApiException(413, "File too large", "Choose a JSON file up to 5 MB.", "products.import_too_large")
    finally:
        await file.close()
    body = parse_product_import(content)
    return await run_in_threadpool(service.import_products, body)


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
    with service.images.lock:
        service.delete_product(product_id)
        service.cleanup_images()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


async def image_content(image: UploadFile | None) -> bytes | None:
    if image is None:
        return None
    try:
        content = await image.read(MAX_IMAGE_BYTES + 1)
        if len(content) > MAX_IMAGE_BYTES:
            raise ApiException(413, "Image too large", "Choose an image up to 5 MB.", "products.image_too_large")
        return content
    finally:
        await image.close()


@router.post("/with-image", response_model=ProductDetails, status_code=201)
async def create_with_image(
    body: Annotated[Json[ProductInput], Form()],
    service: Annotated[ProductService, Depends(get_product_service)],
    image: Annotated[UploadFile | None, File()] = None,
    remove_image: Annotated[bool, Form()] = False,
) -> ProductDetails:
    content = await image_content(image)
    return await run_in_threadpool(service.save_with_image, body, None, content, remove_image)


@router.put("/{product_id}/with-image", response_model=ProductDetails)
async def update_with_image(
    product_id: ProductIdentifier,
    body: Annotated[Json[ProductInput], Form()],
    service: Annotated[ProductService, Depends(get_product_service)],
    image: Annotated[UploadFile | None, File()] = None,
    remove_image: Annotated[bool, Form()] = False,
) -> ProductDetails:
    content = await image_content(image)
    return await run_in_threadpool(service.save_with_image, body, product_id, content, remove_image)


@router.get("/{product_id}/image")
def get_image(
    product_id: ProductIdentifier,
    service: Annotated[ProductService, Depends(get_product_service)],
) -> Response:
    with service.images.lock:
        return Response(
            service.image_path(product_id).read_bytes(),
            media_type="image/png",
            headers={"Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff"},
        )
