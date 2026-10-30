"""Register the ORM table definitions with Base.metadata."""

from .contact import ContactSubmission, ContactSubmissionLimit
from .customers import Customer, CustomerAddress
from .documents import SourceDocument
from .emails import OutboundEmail
from .gmail import GmailConnection, GmailMessage, GmailSyncRun
from .line_checks import PoLineCheck
from .orders import PORequest, PORequestItem, PurchaseOrder, PurchaseOrderItem
from .processing import ProcessingAttempt, ProcessingJob
from .products import Product, ProductDiscountSlab
from .resolutions import PoLineResolution

__all__ = [
    "ContactSubmission",
    "ContactSubmissionLimit",
    "Customer",
    "CustomerAddress",
    "GmailConnection",
    "GmailMessage",
    "GmailSyncRun",
    "OutboundEmail",
    "PORequest",
    "PORequestItem",
    "PoLineCheck",
    "PoLineResolution",
    "ProcessingAttempt",
    "ProcessingJob",
    "Product",
    "ProductDiscountSlab",
    "PurchaseOrder",
    "PurchaseOrderItem",
    "SourceDocument",
]
