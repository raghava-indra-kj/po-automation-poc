"""Customer master maintenance in short database transactions."""

from datetime import UTC, datetime

from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from ...api.errors import ApiException
from ...api.schema import ApiSchema
from ...infra.database.models.customers import Customer, CustomerAddress
from ...infra.database.models.orders import PORequest, PurchaseOrder
from .contracts import Address, CustomerDetails, CustomerInput, CustomerList, CustomerSummary
from .matching import link_pending_requests


def _in_use(session: Session, column_name: str, value: int | list[int]) -> bool:
    ids = value if isinstance(value, list) else [value]
    if not ids:
        return False
    for model in (PORequest, PurchaseOrder):
        column = getattr(model, column_name)
        if session.scalar(select(model.id).where(column.in_(ids)).limit(1)) is not None:
            return True
    return False


def address_dto(address: CustomerAddress) -> Address:
    return Address.model_validate(
        {
            "id": address.id,
            "name": address.name,
            "address": address.address,
            "city": address.city,
            "region": address.region,
            "postal_code": address.postal_code,
            "is_default": address.is_default,
        },
        by_name=True,
    )


class CustomerService:
    """GSTIN and contact email are unique; addresses keep their ids so links from POs survive edits."""

    def __init__(self, factory: sessionmaker[Session]) -> None:
        self.factory = factory

    @staticmethod
    def _dto[T: ApiSchema](schema: type[T], **data: object) -> T:
        return schema.model_validate(data, by_name=True)

    @staticmethod
    def _timestamp(value: datetime) -> datetime:
        return value.replace(tzinfo=UTC)

    @staticmethod
    def _not_found() -> ApiException:
        return ApiException(404, "Not found", "Customer was not found.", "customers.not_found")

    def _customer(self, session: Session, customer_id: int, *, lock: bool = False) -> Customer:
        query = select(Customer).where(Customer.id == customer_id)
        customer = session.scalar(query.with_for_update() if lock else query)
        if customer is None:
            raise self._not_found()
        return customer

    @staticmethod
    def _ensure_unique(session: Session, body: CustomerInput, *, exclude_id: int | None = None) -> None:
        checks = (
            (Customer.gstin, body.gstin, "customers.duplicate_gstin", "A customer with this GSTIN already exists."),
            (
                Customer.contact_email,
                body.contact_email,
                "customers.duplicate_email",
                "A customer with this contact email already exists.",
            ),
        )
        for column, value, code, message in checks:
            if value is None:
                continue
            query = select(Customer.id).where(column == value)
            if exclude_id is not None:
                query = query.where(Customer.id != exclude_id)
            if session.scalar(query.limit(1)) is not None:
                raise ApiException(409, "Duplicate customer", message, code)

    @staticmethod
    def _save_addresses(session: Session, customer_id: int, body: CustomerInput) -> None:
        existing = {
            address.id: address
            for address in session.scalars(select(CustomerAddress).where(CustomerAddress.customer_id == customer_id))
        }
        kept = {address.id for address in body.addresses if address.id is not None}
        unknown = kept - set(existing)
        if unknown:
            raise ApiException(
                422, "Unknown address", "An address does not belong to this customer.", "customers.unknown_address"
            )
        removed = [address_id for address_id in existing if address_id not in kept]
        if _in_use(session, "ship_to_address_id", removed):
            raise ApiException(
                409,
                "Address in use",
                "An address used by a request or purchase order cannot be removed.",
                "customers.address_in_use",
            )
        for address_id in removed:
            session.delete(existing[address_id])
        # With addresses but no default chosen, the first one becomes the default.
        default_index = next((index for index, item in enumerate(body.addresses) if item.is_default), 0)
        for index, item in enumerate(body.addresses):
            address = existing[item.id] if item.id is not None else CustomerAddress(customer_id=customer_id)
            address.name = item.name
            address.address = item.address
            address.city = item.city
            address.region = item.region
            address.postal_code = item.postal_code
            address.is_default = index == default_index
            session.add(address)
        session.flush()

    def _details(self, session: Session, customer: Customer) -> CustomerDetails:
        addresses = session.scalars(
            select(CustomerAddress)
            .where(CustomerAddress.customer_id == customer.id)
            .order_by(CustomerAddress.is_default.desc(), CustomerAddress.id)
        ).all()
        return self._dto(
            CustomerDetails,
            id=customer.id,
            name=customer.name,
            gstin=customer.gstin,
            contact_email=customer.contact_email,
            addresses=[address_dto(address) for address in addresses],
            created_at=self._timestamp(customer.created_at),
            updated_at=self._timestamp(customer.updated_at),
        )

    def list_customers(self, *, search: str | None, page: int, page_size: int) -> CustomerList:
        conditions = []
        if search and search.strip():
            escaped = search.strip().replace("\\", "\\\\").replace("%", r"\%").replace("_", r"\_")
            pattern = f"%{escaped}%"
            conditions.append(
                or_(
                    Customer.name.ilike(pattern, escape="\\"),
                    Customer.gstin.ilike(pattern, escape="\\"),
                    Customer.contact_email.ilike(pattern, escape="\\"),
                )
            )
        address_count = (
            select(func.count(CustomerAddress.id))
            .where(CustomerAddress.customer_id == Customer.id)
            .correlate(Customer)
            .scalar_subquery()
        )
        with self.factory() as session:
            total = session.scalar(select(func.count()).select_from(Customer).where(*conditions)) or 0
            rows = session.execute(
                select(Customer, address_count)
                .where(*conditions)
                .order_by(func.lower(Customer.name), Customer.id)
                .offset((page - 1) * page_size)
                .limit(page_size)
            ).all()
            return self._dto(
                CustomerList,
                items=[
                    self._dto(
                        CustomerSummary,
                        id=customer.id,
                        name=customer.name,
                        gstin=customer.gstin,
                        contact_email=customer.contact_email,
                        address_count=count,
                        updated_at=self._timestamp(customer.updated_at),
                    )
                    for customer, count in rows
                ],
                page=page,
                page_size=page_size,
                total=total,
                total_pages=(total + page_size - 1) // page_size,
            )

    def get_customer(self, customer_id: int) -> CustomerDetails:
        with self.factory() as session:
            return self._details(session, self._customer(session, customer_id))

    def create_customer(self, body: CustomerInput) -> CustomerDetails:
        try:
            with self.factory.begin() as session:
                self._ensure_unique(session, body)
                customer = Customer(name=body.name, gstin=body.gstin, contact_email=body.contact_email)
                session.add(customer)
                session.flush()
                self._save_addresses(session, customer.id, body)
                # Requests waiting for review may now match this customer or one of its addresses.
                link_pending_requests(session)
                customer_id = customer.id
        except IntegrityError as exc:
            raise ApiException(
                409, "Duplicate customer", "A customer with this GSTIN or email exists.", "customers.duplicate"
            ) from exc
        return self.get_customer(customer_id)

    def update_customer(self, customer_id: int, body: CustomerInput) -> CustomerDetails:
        try:
            with self.factory.begin() as session:
                customer = self._customer(session, customer_id, lock=True)
                self._ensure_unique(session, body, exclude_id=customer.id)
                customer.name = body.name
                customer.gstin = body.gstin
                customer.contact_email = body.contact_email
                self._save_addresses(session, customer.id, body)
                link_pending_requests(session)
        except IntegrityError as exc:
            raise ApiException(
                409, "Duplicate customer", "A customer with this GSTIN or email exists.", "customers.duplicate"
            ) from exc
        return self.get_customer(customer_id)

    def delete_customer(self, customer_id: int) -> None:
        with self.factory.begin() as session:
            customer = self._customer(session, customer_id, lock=True)
            address_ids = list(
                session.scalars(select(CustomerAddress.id).where(CustomerAddress.customer_id == customer.id))
            )
            if _in_use(session, "customer_id", customer.id) or _in_use(session, "ship_to_address_id", address_ids):
                raise ApiException(
                    409,
                    "Customer in use",
                    "A customer linked to a request or purchase order cannot be deleted.",
                    "customers.in_use",
                )
            # Addresses are removed by the ON DELETE CASCADE foreign key.
            session.delete(customer)
