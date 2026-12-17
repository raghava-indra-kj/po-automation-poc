"""Register the ORM table definitions with Base.metadata."""

from .app_settings import AppSetting
from .contact import ContactSubmission, ContactSubmissionLimit
from .customers import Customer, CustomerAddress
from .delivery_plans import DeliveryPlan, PlannedDelivery, PlannedDeliveryItem
from .documents import SourceDocument
from .emails import OutboundEmail
from .line_checks import PoLineCheck
from .mail import MailMessage, MailSyncRun
from .orders import PORequest, PORequestItem, PurchaseOrder, PurchaseOrderItem
from .processing import ProcessingAttempt, ProcessingJob
from .products import Product, ProductDiscountSlab, ProductUnitConversion
from .resolutions import PoLineResolution

__all__ = [
    "AppSetting",
    "ContactSubmission",
    "ContactSubmissionLimit",
    "Customer",
    "CustomerAddress",
    "DeliveryPlan",
    "MailMessage",
    "MailSyncRun",
    "OutboundEmail",
    "PORequest",
    "PORequestItem",
    "PlannedDelivery",
    "PlannedDeliveryItem",
    "PoLineCheck",
    "PoLineResolution",
    "ProcessingAttempt",
    "ProcessingJob",
    "Product",
    "ProductDiscountSlab",
    "ProductUnitConversion",
    "PurchaseOrder",
    "PurchaseOrderItem",
    "SourceDocument",
]
