"""Link PO requests to the customer master with exact, explainable rules; never fuzzy."""

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ...infra.database.models.customers import Customer, CustomerAddress
from ...infra.database.models.orders import PORequest

CUSTOMER_ISSUES = ("NEW_CUSTOMER", "NEW_ADDRESS")


def normalize_text(value: str | None) -> str:
    """Addresses and names compare ignoring case and differences in spacing or line breaks."""
    return " ".join((value or "").split()).lower()


def find_customer(session: Session, request: PORequest) -> Customer | None:
    """GSTIN first, then the sender's email, then a name only one customer has.

    A GSTIN identifies one company, so a PO whose GSTIN matches no customer is a new customer: it is never
    linked by email or name, which several companies can share (for example one person sending all orders).
    """
    gstin = (request.buyer_gstin or "").strip().upper()
    if gstin:
        return session.scalar(select(Customer).where(Customer.gstin == gstin))
    email = (request.sender_email or "").strip().lower()
    if email:
        customer = session.scalar(select(Customer).where(Customer.contact_email == email))
        if customer is not None:
            return customer
    name = normalize_text(request.buyer_name)
    if name:
        # Narrow by the first word in SQL, then compare in Python so spacing differences match the same way.
        first_word = func.lower(Customer.name).contains(name.split()[0], autoescape=True)
        candidates = [
            customer
            for customer in session.scalars(select(Customer).where(first_word))
            if normalize_text(customer.name) == name
        ]
        if len(candidates) == 1:
            return candidates[0]
    return None


def find_address(session: Session, customer_id: int, ship_to_address: str | None) -> CustomerAddress | None:
    """The address with the same text, or the default address when the PO gives none."""
    addresses = list(session.scalars(select(CustomerAddress).where(CustomerAddress.customer_id == customer_id)))
    wanted = normalize_text(ship_to_address)
    if not wanted:
        return next((address for address in addresses if address.is_default), None)
    matches = [address for address in addresses if normalize_text(address.address) == wanted]
    return matches[0] if len(matches) == 1 else None


def link_request(session: Session, request: PORequest) -> None:
    """Fill in missing links only; a link that already exists, automatic or chosen by a reviewer, is kept."""
    if request.customer_id is None:
        customer = find_customer(session, request)
        if customer is not None:
            request.customer_id = customer.id
    if request.customer_id is not None and request.ship_to_address_id is None:
        address = find_address(session, request.customer_id, request.ship_to_address)
        if address is not None:
            request.ship_to_address_id = address.id


def link_pending_requests(session: Session) -> int:
    """Re-run matching for requests awaiting review that still miss a link, e.g. after a customer is saved."""
    requests = session.scalars(
        select(PORequest)
        .where(
            PORequest.status == "PENDING_REVIEW",
            (PORequest.customer_id.is_(None)) | (PORequest.ship_to_address_id.is_(None)),
        )
        .with_for_update()
    ).all()
    linked = 0
    for request in requests:
        before = (request.customer_id, request.ship_to_address_id)
        link_request(session, request)
        linked += (request.customer_id, request.ship_to_address_id) != before
    session.flush()
    return linked


def customer_issues(request: PORequest) -> list[str]:
    """Derived from the links, so they can never disagree with them; none until extraction has finished."""
    if request.status in ("PROCESSING", "FAILED"):
        return []
    if request.customer_id is None:
        return ["NEW_CUSTOMER"]
    if request.ship_to_address_id is None:
        return ["NEW_ADDRESS"]
    return []
