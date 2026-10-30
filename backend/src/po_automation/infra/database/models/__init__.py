"""Register the ORM table definitions with Base.metadata."""

from .contact import ContactSubmission, ContactSubmissionLimit
from .documents import SourceDocument
from .gmail import GmailConnection, GmailMessage, GmailSyncRun
from .line_checks import PoLineCheck
from .orders import PORequest, PORequestItem, PurchaseOrder, PurchaseOrderItem
from .processing import ProcessingAttempt, ProcessingJob
from .products import Product, ProductDiscountSlab

__all__ = [
    "ContactSubmission",
    "ContactSubmissionLimit",
    "GmailConnection",
    "GmailMessage",
    "GmailSyncRun",
    "PORequest",
    "PORequestItem",
    "PoLineCheck",
    "ProcessingAttempt",
    "ProcessingJob",
    "Product",
    "ProductDiscountSlab",
    "PurchaseOrder",
    "PurchaseOrderItem",
    "SourceDocument",
]
