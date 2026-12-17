"""Explicitly register application feature routers here when added."""

from fastapi import APIRouter

from ..features.app_settings.router import router as app_settings_router
from ..features.contact.router import router as contact_router
from ..features.customers.router import router as customer_master_router
from ..features.delivery_plans.router import router as delivery_plan_router
from ..features.demo.router import router as demo_router
from ..features.documents.router import document_router, upload_router
from ..features.mail.router import router as mail_router
from ..features.orders.router import customer_router, order_router, request_router
from ..features.processing.router import router as processing_router
from ..features.products.router import router as product_router

router = APIRouter(prefix="/api/v1")

router.include_router(app_settings_router)
router.include_router(processing_router)
router.include_router(upload_router)
router.include_router(document_router)

router.include_router(request_router)
router.include_router(order_router)
router.include_router(delivery_plan_router)
router.include_router(customer_router)
router.include_router(product_router)
router.include_router(customer_master_router)
router.include_router(mail_router)

router.include_router(demo_router)
router.include_router(contact_router)
