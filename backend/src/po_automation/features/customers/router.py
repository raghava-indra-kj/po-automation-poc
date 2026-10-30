"""Customer master HTTP API."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response, status
from fastapi import Path as APIPath

from ...api.errors import ApiException
from .contracts import CustomerDetails, CustomerInput, CustomerList
from .service import CustomerService

# "/customers" already serves the customer-name lookup used by the list filters.
router = APIRouter(prefix="/customer-master", tags=["customer-master"])
CustomerIdentifier = Annotated[int, APIPath(ge=1)]


def get_customer_service(request: Request) -> CustomerService:
    service: CustomerService | None = getattr(request.app.state, "customer_service", None)
    if service is None:
        raise ApiException(
            503, "Service unavailable", "MySQL customer storage is not configured.", "customers.unavailable"
        )
    return service


@router.get("", response_model=CustomerList)
def list_customers(
    service: Annotated[CustomerService, Depends(get_customer_service)],
    search: Annotated[str | None, Query(max_length=200)] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100, alias="pageSize")] = 20,
) -> CustomerList:
    return service.list_customers(search=search, page=page, page_size=page_size)


@router.get("/{customer_id}", response_model=CustomerDetails)
def get_customer(
    customer_id: CustomerIdentifier,
    service: Annotated[CustomerService, Depends(get_customer_service)],
) -> CustomerDetails:
    return service.get_customer(customer_id)


@router.post("", response_model=CustomerDetails, status_code=status.HTTP_201_CREATED)
def create_customer(
    body: CustomerInput,
    service: Annotated[CustomerService, Depends(get_customer_service)],
) -> CustomerDetails:
    return service.create_customer(body)


@router.put("/{customer_id}", response_model=CustomerDetails)
def update_customer(
    customer_id: CustomerIdentifier,
    body: CustomerInput,
    service: Annotated[CustomerService, Depends(get_customer_service)],
) -> CustomerDetails:
    return service.update_customer(customer_id, body)


@router.delete("/{customer_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_customer(
    customer_id: CustomerIdentifier,
    service: Annotated[CustomerService, Depends(get_customer_service)],
) -> Response:
    service.delete_customer(customer_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
