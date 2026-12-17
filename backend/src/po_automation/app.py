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
from .features.app_settings.service import ModelSettings, SelectedModelClient
from .features.contact.service import ContactIntakeService
from .features.contact.upload_boundary import ContactUploadBoundary
from .features.customers.service import CustomerService
from .features.delivery_plans.service import DeliveryPlanService
from .features.demo.service import DemoResetService
from .features.documents.service import DocumentIngestionService
from .features.documents.storage import LocalDocumentStorage
from .features.emails.delivery import EmailDelivery
from .features.emails.service import CustomerEmails
from .features.mail.client import ImapSmtpMailbox, MailboxSettings
from .features.mail.pipeline import MailProcessingPipeline
from .features.mail.sync import MailSyncService
from .features.orders.service import PurchaseOrderService
from .features.po_processing.service import PODocumentPipeline
from .features.processing.service import ProcessingService
from .features.processing.worker import ProcessingWorker
from .features.products.images import ProductImageStorage
from .features.products.service import ProductService
from .features.resolutions.product_suggestions import ProductSuggestionService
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
    mail_configured = not resolved.mail_missing_settings()
    # Customer emails are sent from the configured mailbox, so they need it configured.
    customer_emails = CustomerEmails(processing_service) if processing_service is not None and mail_configured else None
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

    def make_model_client(model: str) -> JsonAIClient:
        assert resolved.ai_api_key is not None
        return OpenAICompatibleJsonClient(
            base_url=resolved.ai_base_url,
            api_key=resolved.ai_api_key.get_secret_value(),
            model=model,
            timeout_seconds=resolved.ai_timeout_seconds,
            json_mode=resolved.ai_json_mode,
        )

    model_client_factory = make_model_client if resolved.ai_enabled and resolved.ai_api_key else None
    model_settings = (
        ModelSettings(database.session_factory, resolved.ai_model, model_client_factory)
        if database is not None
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
        and model_settings
    ):
        client = SelectedModelClient(model_settings)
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

    mail_sync_service: MailSyncService | None = None
    if (
        database is not None
        and processing_service is not None
        and processing_worker is not None
        and document_ingestion_service is not None
        and mail_configured
        and resolved.mail_address
        and resolved.mail_password
        and resolved.mail_imap_host
        and resolved.mail_smtp_host
    ):
        address = resolved.mail_address.strip()
        mailbox = ImapSmtpMailbox(
            MailboxSettings(
                address=address,
                username=(resolved.mail_username or "").strip() or address,
                password=resolved.mail_password.get_secret_value(),
                imap_host=resolved.mail_imap_host.strip(),
                imap_port=resolved.mail_imap_port,
                smtp_host=resolved.mail_smtp_host.strip(),
                smtp_port=resolved.mail_smtp_port,
                folder=resolved.mail_folder,
                sent_folder=(resolved.mail_sent_folder or "").strip() or None,
                timeout_seconds=resolved.mail_timeout_seconds,
            )
        )
        mail_sync_service = MailSyncService(
            database.session_factory,
            mailbox,
            processing_service,
            address=address,
            folder=resolved.mail_folder,
            sync_days=resolved.mail_sync_days,
        )
        mail_pipeline = MailProcessingPipeline(
            database.session_factory,
            mailbox,
            document_ingestion_service.storage,
            processing_service,
            address=address,
        )
        for stage, handler in mail_pipeline.handlers().items():
            processing_worker.register(stage, handler)
        delivery = EmailDelivery(database.session_factory, mailbox, address=address, from_name=resolved.mail_from_name)
        for stage, handler in delivery.handlers().items():
            processing_worker.register(stage, handler)

    product_service = (
        ProductService(
            database.session_factory,
            ProductImageStorage(resolved.product_image_dir),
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
            mail_sync=mail_sync_service,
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
    app.state.model_settings = model_settings
    app.state.database = database
    app.state.processing_service = processing_service
    app.state.processing_worker = processing_worker
    app.state.document_ingestion_service = document_ingestion_service
    app.state.order_service = order_service
    app.state.delivery_plan_service = (
        DeliveryPlanService(database.session_factory, ai_client=client) if database is not None else None
    )
    app.state.product_service = product_service
    app.state.product_suggestion_service = (
        ProductSuggestionService(database.session_factory, order_service, client)
        if database is not None and order_service is not None
        else None
    )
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
    app.state.mail_sync_service = mail_sync_service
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
