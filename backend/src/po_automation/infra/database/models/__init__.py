"""Register all ten ORM table definitions with Base.metadata."""

from .documents import SourceDocument
from .gmail import GmailConnection, GmailMessage, GmailSyncRun
from .orders import PORequest, PORequestItem, PurchaseOrder, PurchaseOrderItem
from .processing import ProcessingAttempt, ProcessingJob

__all__ = [
    "GmailConnection",
    "GmailMessage",
    "GmailSyncRun",
    "PORequest",
    "PORequestItem",
    "ProcessingAttempt",
    "ProcessingJob",
    "PurchaseOrder",
    "PurchaseOrderItem",
    "SourceDocument",
]
