"""Step 9: relational reset, data isolation, file cleanup and API safeguards."""

from datetime import datetime
from decimal import Decimal
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from processing_fixtures import processing_test_database, seed_sample_master_data
from sqlalchemy import event, func, select

import po_automation.app as app_module
from po_automation.config import Settings
from po_automation.features.demo.catalog import render_mysql_seed
from po_automation.features.demo.service import DemoResetService, ResetBusy
from po_automation.features.documents.service import DocumentIngestionService
from po_automation.features.documents.storage import LocalDocumentStorage
from po_automation.features.gmail.sync import GmailSyncService
from po_automation.features.processing.service import ProcessingService
from po_automation.features.processing.worker import ProcessingWorker
from po_automation.infra.database.models.customers import Customer, CustomerAddress
from po_automation.infra.database.models.delivery_plans import DeliveryPlan, PlannedDelivery, PlannedDeliveryItem
from po_automation.infra.database.models.documents import SourceDocument
from po_automation.infra.database.models.emails import OutboundEmail
from po_automation.infra.database.models.gmail import GmailConnection, GmailMessage, GmailSyncRun
from po_automation.infra.database.models.line_checks import PoLineCheck
from po_automation.infra.database.models.orders import PORequest, PORequestItem, PurchaseOrder, PurchaseOrderItem
from po_automation.infra.database.models.processing import ProcessingAttempt, ProcessingJob
from po_automation.infra.database.models.products import Product, ProductDiscountSlab, ProductUnitConversion
from po_automation.infra.database.models.resolutions import PoLineResolution

TABLES = (
    GmailConnection,
    GmailSyncRun,
    GmailMessage,
    SourceDocument,
    ProcessingJob,
    ProcessingAttempt,
    PORequest,
    PORequestItem,
    PurchaseOrder,
    PurchaseOrderItem,
)


def row_counts(factory):
    with factory() as session:
        return {
            table.__tablename__: int(session.scalar(select(func.count()).select_from(table)) or 0) for table in TABLES
        }


def store_fixture(storage: LocalDocumentStorage) -> str:
    key = f"uploads/{uuid4().hex}.pdf"
    path = storage.path_for(key)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"%PDF-1.4\nfixture")
    return key


def seed_data(factory, storage):
    gmail_key = store_fixture(storage)
    manual_key = store_fixture(storage)
    now = datetime(2026, 10, 9, 12)
    with factory.begin() as session:
        # Accepted orders always link a product, a customer and a ship-to address.
        product = Product(
            sku="HC-1N",
            name="Hair Color",
            uom="pieces",
            shipper_size=1,
            list_price=Decimal("245"),
            tax_rate=Decimal("18"),
        )
        customer = Customer(name="Velvet Roots")
        session.add_all([product, customer])
        session.flush()
        address = CustomerAddress(customer_id=customer.id, address="Peenya", is_default=True)
        session.add(address)
        session.flush()
        connection = GmailConnection(
            google_account_id="google-1",
            email="demo@gmail.com",
            status="CONNECTED",
            refresh_token_encrypted="encrypted-token-test",
            last_synced_at=now,
        )
        session.add(connection)
        session.flush()
        run = GmailSyncRun(connection_id=connection.id, gmail_query="has:attachment", status="SUCCEEDED")
        session.add(run)
        session.flush()
        message = GmailMessage(
            connection_id=connection.id,
            first_seen_sync_run_id=run.id,
            gmail_message_id="msg-1",
            received_at=now,
        )
        session.add(message)
        session.flush()
        documents = [
            SourceDocument(
                source="GMAIL",
                gmail_message_record_id=message.id,
                gmail_part_key="1",
                original_filename="g.pdf",
                storage_key=gmail_key,
                classification="PO",
                received_at=now,
            ),
            SourceDocument(
                source="UPLOAD",
                original_filename="m.pdf",
                storage_key=manual_key,
                classification="PO",
                received_at=now,
            ),
        ]
        session.add_all(documents)
        session.flush()
        for number, document in enumerate(documents, start=1):
            req = PORequest(
                source_document_id=document.id,
                status="ACCEPTED",
                po_number=f"PO-{number}",
                po_date=now.date(),
                buyer_name="Buyer",
                supplier_name="Supplier",
            )
            session.add(req)
            session.flush()
            session.add(PORequestItem(request_id=req.id, line_number=1, description="Hair color", quantity=2))
            po = PurchaseOrder(
                source_request_id=req.id,
                po_number=req.po_number,
                po_date=req.po_date,
                buyer_name=req.buyer_name,
                supplier_name=req.supplier_name,
                accepted_at=now,
                customer_id=customer.id,
                ship_to_address_id=address.id,
                subtotal=Decimal("490"),
                tax_amount=Decimal("88.20"),
                grand_total=Decimal("578.20"),
            )
            session.add(po)
            session.flush()
            session.add(
                PurchaseOrderItem(
                    purchase_order_id=po.id,
                    product_id=product.id,
                    line_number=1,
                    description="Hair color",
                    quantity=2,
                    unit_price=Decimal("245"),
                    tax_rate=Decimal("18"),
                    line_amount=Decimal("490"),
                )
            )
            job = ProcessingJob(
                source_document_id=document.id,
                stage="IDENTIFY",
                status="SUCCEEDED",
                attempt_count=1,
                max_attempts=3,
                next_attempt_at=now,
            )
            session.add(job)
            session.flush()
            session.add(ProcessingAttempt(job_id=job.id, attempt_number=1, status="SUCCEEDED"))
        job = ProcessingJob(
            gmail_message_record_id=message.id,
            stage="FETCH_MESSAGE",
            status="SUCCEEDED",
            attempt_count=1,
            max_attempts=3,
            next_attempt_at=now,
        )
        session.add(job)
        session.flush()
        session.add(ProcessingAttempt(job_id=job.id, attempt_number=1, status="SUCCEEDED"))
    return gmail_key, manual_key


@pytest.fixture
def demo(tmp_path: Path):
    engine, factory = processing_test_database(tmp_path / "demo.sqlite")
    storage = LocalDocumentStorage(tmp_path / "documents", max_upload_bytes=1024 * 1024)
    service = DemoResetService(factory, storage)
    yield engine, factory, storage, service
    engine.dispose()


def test_gmail_reset_preserves_manual_records_and_connection(demo):
    _, factory, storage, service = demo
    gmail_key, manual_key = seed_data(factory, storage)
    result = service.reset("gmail")
    assert result.scope == "gmail"
    assert result.deleted.purchase_orders == result.deleted.po_requests == 1
    assert result.deleted.source_documents == 1
    assert result.deleted.gmail_messages == result.deleted.gmail_sync_runs == 1
    assert result.deleted.processing_jobs == result.deleted.processing_attempts == 2
    assert result.files_deleted == 1 and result.file_cleanup_failures == 0
    assert not storage.path_for(gmail_key).exists()
    assert storage.path_for(manual_key).is_file()
    counts = row_counts(factory)
    assert counts == {
        "gmail_connections": 1,
        "gmail_sync_runs": 0,
        "gmail_messages": 0,
        "source_documents": 1,
        "processing_jobs": 1,
        "processing_attempts": 1,
        "po_requests": 1,
        "po_request_items": 1,
        "purchase_orders": 1,
        "purchase_order_items": 1,
    }
    with factory() as session:
        connection = session.scalar(select(GmailConnection))
        assert connection.refresh_token_encrypted == "encrypted-token-test"
        assert connection.status == "CONNECTED" and connection.last_synced_at is None
        assert session.scalars(select(Product.sku)).all() == ["HC-1N"]
        assert session.scalars(select(Customer.name)).all() == ["Velvet Roots"]
        assert session.scalars(select(CustomerAddress.address)).all() == ["Peenya"]
    assert service.reset("gmail").files_deleted == 0  # Repeat is safe.


def test_reset_clears_customer_and_request_data_and_restores_catalog(demo):
    _, factory, storage, service = demo
    seed_data(factory, storage)
    with factory.begin() as session:
        product = session.scalar(select(Product))
        address = session.scalar(select(CustomerAddress))
        for request in session.scalars(select(PORequest)):
            request.customer_id, request.ship_to_address_id = address.customer_id, address.id
        for item in session.scalars(select(PORequestItem)):
            session.add(
                PoLineCheck(
                    request_item_id=item.id,
                    product_id=product.id,
                    product_match_status="MATCHED",
                    price_status="MISMATCH",
                    quantity_status="FULL_SHIPPERS",
                    checked_at=datetime(2026, 10, 9, 12),
                )
            )
            session.add(
                PoLineResolution(
                    request_id=item.request_id,
                    line_number=item.line_number,
                    issue="PRICE_MISMATCH",
                    action="KEEP_CUSTOMER_PRICE",
                    created_at=datetime(2026, 10, 9, 12),
                )
            )
            session.add(
                OutboundEmail(
                    request_id=item.request_id, kind="RECEIVED", recipient="buyer@example.com", subject="Re", body="Hi"
                )
            )
        edited = Product(
            sku="1335884", name="Edited", uom="Case", shipper_size=1, list_price=Decimal("1"), tax_rate=Decimal("18")
        )
        session.add(edited)
        session.flush()
        session.add_all(
            [
                ProductDiscountSlab(product_id=edited.id, min_quantity=1, discount_pct=99),
                ProductUnitConversion(product_id=edited.id, alternate_unit="Custom", unit_key="custom", factor=99),
            ]
        )

    for _ in range(2):
        service.reset("all")
        with factory() as session:
            for model in (PoLineCheck, PoLineResolution, OutboundEmail, PORequest, Customer, CustomerAddress):
                assert session.scalar(select(func.count()).select_from(model)) == 0
            products = {product.sku: product for product in session.scalars(select(Product))}
            assert set(products) == {
                "1335884",
                "1367281",
                "1511183",
                "848742",
                "1669715",
                "271857",
                "135462",
                "2789092",
                "2969712",
                "446180",
            }
            restored = products["1335884"]
            assert restored.name == "LOCTITE 243 medium-strength threadlocker, 50 mL"
            assert (restored.uom, restored.shipper_size, restored.list_price) == ("Bottle", 10, 700)
            assert [(slab.min_quantity, slab.max_quantity, slab.discount_pct) for slab in restored.discount_slabs] == [
                (100, Decimal("499.999"), 2),
                (500, None, 4),
            ]
            conversions = session.execute(
                select(ProductUnitConversion.unit_key, ProductUnitConversion.factor).where(
                    ProductUnitConversion.product_id == restored.id
                )
            ).all()
            assert {unit: factor for unit, factor in conversions} == {"ea": 1, "cs": 10, "carton": 10, "pcs": 1}
            assert session.scalar(select(func.count()).select_from(ProductDiscountSlab)) == 20
            assert session.scalar(select(func.count()).select_from(ProductUnitConversion)) == 30


def test_standalone_sql_matches_demo_catalog():
    seed = Path(__file__).resolve().parents[1] / "seeds" / "products.sql"
    assert seed.read_text(encoding="utf-8") == render_mysql_seed()


def test_full_reset_clears_business_data_and_orphan_files_but_not_credentials(demo):
    _, factory, storage, service = demo
    gmail_key, manual_key = seed_data(factory, storage)
    orphan = store_fixture(storage)  # e.g. file left by a prior failed NOT_PO cleanup
    result = service.reset("all")
    assert result.deleted.po_requests == result.deleted.purchase_orders == 2
    assert result.deleted.source_documents == 2
    assert result.deleted.processing_jobs == result.deleted.processing_attempts == 3
    assert result.files_deleted == 3 and result.file_cleanup_failures == 0
    assert all(not storage.path_for(key).exists() for key in (gmail_key, manual_key, orphan))
    assert row_counts(factory) == {name: (1 if name == "gmail_connections" else 0) for name in row_counts(factory)}
    with factory() as session:
        assert session.scalar(select(GmailConnection)).refresh_token_encrypted == "encrypted-token-test"
    assert service.reset("all").files_deleted == 0


@pytest.mark.parametrize("scope", ["gmail", "all"])
def test_reset_removes_delivery_plans_and_allocations_only_for_selected_orders(demo, scope):
    _, factory, storage, service = demo
    seed_data(factory, storage)
    with factory.begin() as session:
        manual_order_id = session.scalar(select(PurchaseOrder.id).where(PurchaseOrder.po_number == "PO-2"))
        for line in session.scalars(select(PurchaseOrderItem)):
            plan = DeliveryPlan(purchase_order_id=line.purchase_order_id, status="DRAFT", revision=1)
            session.add(plan)
            session.flush()
            delivery = PlannedDelivery(plan_id=plan.id, purchase_order_id=line.purchase_order_id, sequence_no=1)
            session.add(delivery)
            session.flush()
            session.add(
                PlannedDeliveryItem(
                    planned_delivery_id=delivery.id,
                    purchase_order_id=line.purchase_order_id,
                    purchase_order_item_id=line.id,
                    quantity=line.quantity,
                )
            )

    result = service.reset(scope)
    assert result.deleted.purchase_orders == (1 if scope == "gmail" else 2)

    with factory() as session:
        remaining = [manual_order_id] if scope == "gmail" else []
        for model in (DeliveryPlan, PlannedDelivery, PlannedDeliveryItem):
            assert session.scalars(select(model.purchase_order_id)).all() == remaining


def test_rollback_preserves_rows_and_files_on_database_failure(demo):
    engine, factory, storage, service = demo
    gmail_key, manual_key = seed_data(factory, storage)
    before = row_counts(factory)

    def fail_catalog_insert(_conn, _cursor, statement, _parameters, _context, _executemany):
        if statement.strip().lower().startswith("insert into product_unit_conversions"):
            raise RuntimeError("Injected database failure")

    event.listen(engine, "before_cursor_execute", fail_catalog_insert)
    try:
        with pytest.raises(RuntimeError, match="Injected database failure"):
            service.reset("all")
    finally:
        event.remove(engine, "before_cursor_execute", fail_catalog_insert)

    assert row_counts(factory) == before
    with factory() as session:
        assert session.scalars(select(Product.sku)).all() == ["HC-1N"]
        assert session.scalars(select(Customer.name)).all() == ["Velvet Roots"]
        assert session.scalars(select(CustomerAddress.address)).all() == ["Peenya"]
    assert storage.path_for(gmail_key).is_file()
    assert storage.path_for(manual_key).is_file()
    assert service.reset("all").deleted.po_requests == 2


def test_postcommit_cleanup_failure_is_reported_and_next_full_reset_recovers(demo, monkeypatch):
    _, factory, storage, service = demo
    gmail_key, _manual_key = seed_data(factory, storage)
    real_delete = storage.delete

    def fail_delete(_key):
        raise OSError("No disk access")

    monkeypatch.setattr(storage, "delete", fail_delete)
    result = service.reset("all")
    assert result.deleted.purchase_orders == 2
    assert result.file_cleanup_failures == 2
    assert row_counts(factory)["po_requests"] == 0
    assert storage.path_for(gmail_key).is_file()
    monkeypatch.setattr(storage, "delete", real_delete)
    retry = service.reset("all")
    assert retry.files_deleted == 2 and retry.file_cleanup_failures == 0


def test_reset_refuses_active_sync_worker_upload_or_another_reset(demo):
    _, factory, storage, _ = demo
    processing = ProcessingService(factory)
    worker = ProcessingWorker(processing)
    ingestion = DocumentIngestionService(factory, storage, processing)
    service = DemoResetService(factory, storage, worker=worker, ingestion=ingestion)
    with worker.idle_guard() as acquired:
        assert acquired
        with pytest.raises(ResetBusy, match="processing is active"):
            service.reset("all")
    with ingestion.idle_guard() as acquired:
        assert acquired
        with pytest.raises(ResetBusy, match="upload is active"):
            service.reset("gmail")
    assert service._reset_lock.acquire(blocking=False)
    try:
        with pytest.raises(ResetBusy, match="already in progress"):
            service.reset("gmail")
    finally:
        service._reset_lock.release()


def test_reset_refuses_gmail_sync_lock(demo):
    from unittest.mock import Mock

    _, factory, storage, _ = demo
    sync = GmailSyncService(factory, Mock(), ProcessingService(factory), query="has:attachment")
    service = DemoResetService(factory, storage, gmail_sync=sync)
    with sync.idle_guard() as acquired:
        assert acquired
        with pytest.raises(ResetBusy, match="synchronization is active"):
            service.reset("all")
    assert service.reset("all").deleted.gmail_messages == 0


def test_reset_endpoint_requires_local_request_and_explicit_confirmation(demo):
    _, factory, storage, service = demo
    seed_data(factory, storage)
    app = app_module.create_app(Settings(processing_enabled=False))
    app.state.demo_reset_service = service
    with TestClient(app, client=("127.0.0.1", 50000)) as local:
        response = local.post("/api/v1/demo/reset", json={"scope": "all", "confirmation": "WRONG"})
        assert response.status_code == 422
        assert row_counts(factory)["po_requests"] == 2
        response = local.post("/api/v1/demo/reset", json={"scope": "gmail", "confirmation": "RESET"})
        assert response.status_code == 200, response.text
        assert response.json()["deleted"]["purchaseOrders"] == 1
        assert response.json()["filesDeleted"] == 1
        assert local.get("/health").status_code == 200
    with TestClient(app, client=("192.168.1.80", 50000)) as remote:
        response = remote.post(
            "/api/v1/demo/reset",
            json={"scope": "all", "confirmation": "RESET"},
            headers={"X-Forwarded-For": "127.0.0.1"},
        )
        assert response.status_code == 403
        assert response.json()["code"] == "demo.local_only"
    assert row_counts(factory)["po_requests"] == 1


def test_api_reset_busy_is_not_a_server_failure(demo):
    _, factory, storage, _ = demo
    processing = ProcessingService(factory)
    worker = ProcessingWorker(processing)
    service = DemoResetService(factory, storage, worker=worker)
    app = app_module.create_app(Settings(processing_enabled=False))
    app.state.demo_reset_service = service
    with TestClient(app, client=("127.0.0.1", 50000)) as client:
        with worker.idle_guard() as acquired:
            assert acquired
            response = client.post("/api/v1/demo/reset", json={"scope": "all", "confirmation": "RESET"})
        assert response.status_code == 409
        assert response.json()["code"] == "demo.busy"


def test_gmail_to_confirmed_po_reset_and_resync(tmp_path: Path):
    """Live service integration with mocked Gmail and AI, including accepting a PO."""
    from test_gmail_oauth_sync import MockGoogle, authorize, create_services
    from test_po_ai_pipeline import FakeAI, sample_po

    from po_automation.features.orders.service import PurchaseOrderService
    from po_automation.features.po_processing.service import PODocumentPipeline

    google = MockGoogle()
    engine, factory, gateway, oauth, sync, worker, storage = create_services(tmp_path, google)
    seed_sample_master_data(factory)
    ai = FakeAI([{"classification": "PO"}, {"classification": "NOT_PO"}, sample_po()])
    for stage, handler in PODocumentPipeline(factory, storage, worker.service, ai).handlers().items():
        worker.register(stage, handler)
    service = DemoResetService(factory, storage, worker=worker, gmail_sync=sync)
    try:
        authorize(oauth)
        assert sync.sync().status == "SUCCEEDED"
        for _ in range(20):
            if not worker.run_once():
                break
        with factory() as session:
            request_id = session.scalar(select(PORequest.id))
        assert request_id is not None
        accepted = PurchaseOrderService(factory, storage).accept_request(request_id)
        assert accepted.status == "ACCEPTED"
        assert row_counts(factory)["purchase_order_items"] == 2
        remote_calls_before_reset = len(google.calls)
        result = service.reset("gmail")
        assert len(google.calls) == remote_calls_before_reset  # Never modifies or even calls Gmail.
        assert result.deleted.purchase_orders == 1 and result.deleted.po_requests == 1
        assert result.deleted.gmail_messages == 2 and result.deleted.source_documents == 2
        assert result.file_cleanup_failures == 0
        assert row_counts(factory)["gmail_connections"] == 1
        assert row_counts(factory)["gmail_messages"] == 0
        assert row_counts(factory)["purchase_order_items"] == 0
        ai.responses.extend([{"classification": "PO"}, {"classification": "NOT_PO"}, sample_po()])
        assert sync.sync().new_messages == 2  # Old Gmail IDs can be re-imported.
        for _ in range(20):
            if not worker.run_once():
                break
        assert row_counts(factory)["gmail_messages"] == 2
        assert row_counts(factory)["po_requests"] == 1
        assert row_counts(factory)["purchase_orders"] == 0  # Requires fresh acceptance.
    finally:
        gateway.close()
        engine.dispose()


def test_running_worker_blocks_reset_until_stage_finishes(demo):
    from threading import Event, Thread

    from po_automation.features.processing.contracts import StageHandler, StageResult

    _, factory, storage, _ = demo
    started = Event()
    release = Event()
    processing = ProcessingService(factory)
    worker = ProcessingWorker(processing)

    def execute(_lease):
        started.set()
        assert release.wait(3)
        return StageResult()

    worker.register("IDENTIFY", StageHandler(execute=execute))
    with factory.begin() as session:
        doc = SourceDocument(source="UPLOAD", received_at=datetime(2026, 10, 9, 12))
        session.add(doc)
        session.flush()
        processing.enqueue_in_session(session, "IDENTIFY", source_document_id=doc.id)
    service = DemoResetService(factory, storage, worker=worker)
    thread = Thread(target=worker.run_once)
    thread.start()
    try:
        assert started.wait(3)
        with pytest.raises(ResetBusy, match="processing is active"):
            service.reset("all")
        assert row_counts(factory)["source_documents"] == 1
    finally:
        release.set()
        thread.join(3)
    assert not thread.is_alive()
    assert service.reset("all").deleted.source_documents == 1


def test_full_http_manual_po_lifecycle_through_demo_reset(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Real FastAPI routes: upload -> classify -> extract -> accept -> reset -> 404."""
    from document_fixtures import pdf_bytes
    from test_po_ai_pipeline import FakeAI, sample_po

    engine, factory = processing_test_database(tmp_path / "integration.sqlite")
    seed_sample_master_data(factory)
    ai = FakeAI([{"classification": "PO"}, sample_po()])

    class FakeDatabase:
        def __init__(self, _url):
            self.session_factory = factory

        def dispose(self):
            engine.dispose()

    monkeypatch.setattr(app_module, "Database", FakeDatabase)
    monkeypatch.setattr(app_module, "OpenAICompatibleJsonClient", lambda **_kwargs: ai)
    from pydantic import SecretStr

    app = app_module.create_app(
        Settings(
            database_url=SecretStr("mysql+pymysql://fake/db"),
            ai_api_key=SecretStr("fake-secret"),
            ai_model="fake-model",
            document_storage_dir=tmp_path / "storage",
            product_image_dir=tmp_path / "product-images",
            processing_enabled=False,
        )
    )
    assert app.state.demo_reset_service is not None
    with TestClient(app, client=("127.0.0.1", 50000)) as client:
        uploaded = client.post("/api/v1/requests/upload", files={"file": ("sample.pdf", pdf_bytes())})
        assert uploaded.status_code == 202, uploaded.text
        assert app.state.processing_worker.run_once()  # Identify
        assert app.state.processing_worker.run_once()  # Extract
        requests = client.get("/api/v1/requests").json()
        assert requests["total"] == 1
        request_id = requests["items"][0]["id"]
        accepted = client.post(f"/api/v1/requests/{request_id}/accept")
        assert accepted.status_code == 200, accepted.text
        order_id = accepted.json()["purchaseOrderId"]
        assert client.get(f"/api/v1/purchase-orders/{order_id}").status_code == 200
        assert client.get("/api/v1/purchase-orders").json()["total"] == 1
        reset = client.post("/api/v1/demo/reset", json={"scope": "all", "confirmation": "RESET"})
        assert reset.status_code == 200, reset.text
        assert reset.json()["deleted"]["purchaseOrders"] == 1
        assert client.get("/api/v1/requests").json()["total"] == 0
        assert client.get("/api/v1/purchase-orders").json()["total"] == 0
        assert client.get("/api/v1/customer-master").json()["total"] == 0
        assert client.get("/api/v1/products").json()["total"] == 10
        assert client.get(f"/api/v1/purchase-orders/{order_id}").status_code == 404
    assert row_counts(factory)["source_documents"] == 0
