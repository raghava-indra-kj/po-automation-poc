"""Application factory and global API infrastructure registration."""

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .api.errors import UnhandledErrorMiddleware, register_exception_handlers
from .api.health import router as health_router
from .api.request_id import RequestIdMiddleware
from .api.router import router as api_router
from .config import Settings, load_settings
from .features.contact.service import ContactIntakeService
from .features.contact.upload_boundary import ContactUploadBoundary
from .features.customers.service import CustomerService
from .features.delivery_plans.service import DeliveryPlanService
from .features.demo.service import DemoResetService
from .features.documents.service import DocumentIngestionService
from .features.documents.storage import LocalDocumentStorage
from .features.emails.delivery import EmailDelivery
from .features.emails.service import CustomerEmails
from .features.gmail.client import GoogleGateway
from .features.gmail.oauth import GmailOAuth
from .features.gmail.pipeline import GmailProcessingPipeline
from .features.gmail.sync import GmailSyncService
from .features.orders.service import PurchaseOrderService
from .features.po_processing.service import PODocumentPipeline
from .features.processing.service import ProcessingService
from .features.processing.worker import ProcessingWorker
from .features.products.images import ProductImageStorage
from .features.products.service import ProductService
from .infra.ai.client import JsonAIClient, OpenAICompatibleJsonClient
from .infra.database.session import Database
from .infra.frontend import register_frontend
from .infra.logging import configure_logging


def create_app(settings: Settings | None = None) -> FastAPI:
    """Create an independent application instance using validated configuration."""
    resolved = settings if settings is not None else load_settings()
    configure_logging(resolved.log_level)

    database = Database(resolved.database_url) if resolved.database_url is not None else None
    processing_service = (
        ProcessingService(
            database.session_factory,
            max_attempts=resolved.processing_max_attempts,
            lease_seconds=resolved.processing_lease_seconds,
        )
        if database is not None
        else None
    )
    document_ingestion_service = (
        DocumentIngestionService(
            database.session_factory,
            LocalDocumentStorage(resolved.document_storage_dir, max_upload_bytes=resolved.document_max_upload_bytes),
            processing_service,
        )
        if database is not None and processing_service is not None
        else None
    )
    gmail_configured = bool(
        resolved.gmail_client_id and resolved.gmail_client_secret and resolved.gmail_token_encryption_key
    )
    # Customer emails are replies sent through the connected Gmail account, so they need Gmail configured.
    customer_emails = (
        CustomerEmails(processing_service) if processing_service is not None and gmail_configured else None
    )
    order_service = (
        PurchaseOrderService(database.session_factory, document_ingestion_service.storage, emails=customer_emails)
        if database is not None and document_ingestion_service is not None
        else None
    )
    processing_worker = (
        ProcessingWorker(processing_service, poll_seconds=resolved.processing_poll_seconds)
        if processing_service is not None
        else None
    )

    po_pipeline: PODocumentPipeline | None = None
    client: JsonAIClient | None = None
    if (
        database is not None
        and processing_service is not None
        and processing_worker is not None
        and document_ingestion_service is not None
        and resolved.ai_enabled
        and resolved.ai_api_key
        and resolved.ai_model
    ):
        client = OpenAICompatibleJsonClient(
            base_url=resolved.ai_base_url,
            api_key=resolved.ai_api_key.get_secret_value(),
            model=resolved.ai_model,
            timeout_seconds=resolved.ai_timeout_seconds,
            json_mode=resolved.ai_json_mode,
        )
        po_pipeline = PODocumentPipeline(
            database.session_factory,
            document_ingestion_service.storage,
            processing_service,
            client,
            identification_max_chars=resolved.ai_identification_max_chars,
            extraction_max_chars=resolved.ai_extraction_max_chars,
            emails=customer_emails,
        )
        for stage, handler in po_pipeline.handlers().items():
            processing_worker.register(stage, handler)

    gmail_gateway: GoogleGateway | None = None
    gmail_oauth: GmailOAuth | None = None
    gmail_sync_service: GmailSyncService | None = None
    if (
        database is not None
        and processing_service is not None
        and processing_worker is not None
        and document_ingestion_service is not None
        and resolved.gmail_client_id
        and resolved.gmail_client_secret
        and resolved.gmail_token_encryption_key
    ):
        gmail_gateway = GoogleGateway()
        gmail_oauth = GmailOAuth(
            database.session_factory,
            gmail_gateway,
            client_id=resolved.gmail_client_id,
            client_secret=resolved.gmail_client_secret.get_secret_value(),
            redirect_uri=resolved.gmail_redirect_uri,
            encryption_key=resolved.gmail_token_encryption_key.get_secret_value(),
        )
        gmail_sync_service = GmailSyncService(
            database.session_factory,
            gmail_oauth,
            processing_service,
            query=resolved.gmail_sync_query,
            page_size=resolved.gmail_sync_page_size,
            max_pages=resolved.gmail_sync_max_pages,
        )
        gmail_pipeline = GmailProcessingPipeline(
            database.session_factory,
            gmail_oauth,
            document_ingestion_service.storage,
            processing_service,
        )
        for stage, handler in gmail_pipeline.handlers().items():
            processing_worker.register(stage, handler)
        for stage, handler in EmailDelivery(database.session_factory, gmail_oauth).handlers().items():
            processing_worker.register(stage, handler)

    product_service = (
        ProductService(
            database.session_factory,
            ProductImageStorage(resolved.product_image_dir, resolved.product_image_presets_dir),
        )
        if database is not None
        else None
    )

    demo_reset_service = (
        DemoResetService(
            database.session_factory,
            document_ingestion_service.storage,
            worker=processing_worker,
            ingestion=document_ingestion_service,
            gmail_sync=gmail_sync_service,
            products=product_service,
        )
        if database is not None and document_ingestion_service is not None
        else None
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncGenerator[None]:
        if processing_worker is not None and resolved.processing_enabled:
            processing_worker.start()
        try:
            yield
        finally:
            if processing_worker is not None:
                processing_worker.stop()
            if gmail_gateway is not None:
                gmail_gateway.close()
            if database is not None:
                database.dispose()

    is_production = resolved.environment == "production"
    app = FastAPI(
        title=resolved.name,
        lifespan=lifespan,
        docs_url=None if is_production else "/docs",
        redoc_url=None if is_production else "/redoc",
        openapi_url=None if is_production else "/openapi.json",
    )
    app.state.settings = resolved
    app.state.database = database
    app.state.processing_service = processing_service
    app.state.processing_worker = processing_worker
    app.state.document_ingestion_service = document_ingestion_service
    app.state.order_service = order_service
    app.state.delivery_plan_service = (
        DeliveryPlanService(database.session_factory, ai_client=client) if database is not None else None
    )
    app.state.product_service = product_service
    app.state.customer_service = CustomerService(database.session_factory) if database is not None else None
    app.state.po_pipeline = po_pipeline
    app.state.contact_intake_service = (
        ContactIntakeService(
            document_ingestion_service,
            max_submissions=resolved.contact_max_submissions_per_minute,
        )
        if document_ingestion_service is not None and po_pipeline is not None
        else None
    )
    app.state.gmail_oauth = gmail_oauth
    app.state.gmail_sync_service = gmail_sync_service
    app.state.gmail_gateway = gmail_gateway
    app.state.demo_reset_service = demo_reset_service

    register_exception_handlers(app)
    app.include_router(health_router)
    app.include_router(api_router)
    if resolved.frontend_dist is not None:
        register_frontend(app, resolved.frontend_dist)

    # Registration is inner → outer. An error boundary inside CORS ensures that
    # 500 responses are sanitized and still receive CORS headers when allowed.
    app.add_middleware(UnhandledErrorMiddleware)
    app.add_middleware(ContactUploadBoundary, max_bytes=resolved.document_max_upload_bytes)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=resolved.cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["*"],
        expose_headers=["X-Request-ID"],
    )
    # This middleware is outermost so even CORS preflight receives a request ID.
    app.add_middleware(RequestIdMiddleware)

    return app
