"""Offline mailbox tests: discovery, attachment downloads, retries, the IMAP/SMTP client and the mail API."""

import imaplib
import smtplib
from dataclasses import replace
from datetime import date, timedelta
from email.message import EmailMessage
from pathlib import Path

import pytest
from document_fixtures import docx_bytes, pdf_bytes, xlsx_bytes
from fastapi.testclient import TestClient
from mail_fixtures import ADDRESS, FakeMailbox, create_services, drain, order_email
from processing_fixtures import processing_test_database
from pydantic import SecretStr
from sqlalchemy import func, select
from test_po_ai_pipeline import FakeAI, sample_po

import po_automation.app as app_module
from po_automation.config import Settings
from po_automation.features.mail.client import ImapSmtpMailbox, MailboxSettings, MailGatewayError
from po_automation.features.po_processing.service import PODocumentPipeline
from po_automation.features.processing.service import utc_database_now
from po_automation.infra.database.models.documents import SourceDocument
from po_automation.infra.database.models.mail import MailMessage, MailSyncRun
from po_automation.infra.database.models.orders import PORequest
from po_automation.infra.database.models.processing import ProcessingAttempt, ProcessingJob

EMAIL_STAGES = {"EMAIL_RECEIVED", "EMAIL_DISCREPANCY", "EMAIL_DECISION"}


def two_orders(mailbox: FakeMailbox) -> None:
    mailbox.deliver(order_email(message_id="<msg1@buyer.example>"))
    mailbox.deliver(order_email(message_id="<msg2@buyer.example>"))


def test_sync_processes_attachments_marks_emails_read_and_never_imports_twice(tmp_path: Path) -> None:
    mailbox = FakeMailbox()
    two_orders(mailbox)
    engine, factory, sync, worker, storage = create_services(tmp_path, mailbox)
    fake = FakeAI([{"classification": "PO"}, {"classification": "NOT_PO"}, sample_po()])
    for stage, handler in PODocumentPipeline(factory, storage, worker.service, fake).handlers().items():
        worker.register(stage, handler)
    try:
        result = sync.sync()
        assert result.status == "SUCCEEDED"
        assert (result.messages_discovered, result.new_messages) == (2, 2)
        assert mailbox.searches[0]["after_uid"] is None
        assert mailbox.searches[0]["since"] == date.today() - timedelta(days=7)
        drain(worker)
        assert mailbox.seen == {1, 2}
        with factory() as session:
            messages = session.scalars(select(MailMessage).order_by(MailMessage.uid)).all()
            assert [m.internet_message_id for m in messages] == ["<msg1@buyer.example>", "<msg2@buyer.example>"]
            assert all(m.fetched_at is not None and m.received_at is not None for m in messages)
            assert session.scalar(select(func.count()).select_from(SourceDocument)) == 2
            request = session.scalar(select(PORequest))
            assert request is not None and request.status == "PENDING_REVIEW"
            assert request.sender_email == "buyer@example.com"
            assert request.email_subject == "Order attachment"
            assert request.po_number == "D-2026-110"
            document = session.get(SourceDocument, request.source_document_id)
            assert document.source == "EMAIL" and document.original_filename == "purchase-order.pdf"
            ignored = session.scalar(select(SourceDocument).where(SourceDocument.classification == "NOT_PO"))
            assert ignored is not None and ignored.storage_key is None
            assert session.scalar(select(func.count()).select_from(ProcessingJob)) == 7
            assert session.scalar(select(func.count()).select_from(ProcessingAttempt)) == 7

        again = sync.sync()
        assert again.status == "SUCCEEDED" and again.new_messages == 0
        assert mailbox.searches[-1] == {"after_uid": 2, "uid_validity": 7, "since": mailbox.searches[0]["since"]}
        assert not worker.run_once()

        mailbox.deliver(order_email(message_id="<msg3@buyer.example>"))
        third = sync.sync()
        assert (third.messages_discovered, third.new_messages) == (1, 1)
        assert sync.latest() == third
    finally:
        engine.dispose()


def test_own_emails_unsupported_files_and_plain_emails_create_no_documents(tmp_path: Path) -> None:
    mailbox = FakeMailbox(skip_own=False)  # As if the server's sender filter missed one.
    mailbox.deliver(order_email(sender=f"Henkel Order Desk <{ADDRESS}>"))
    mailbox.deliver(order_email(attachments=(("notes.txt", b"hello"),)))
    mailbox.deliver(order_email(attachments=()))
    engine, factory, sync, worker, _storage = create_services(tmp_path, mailbox)
    try:
        assert sync.sync().new_messages == 3
        drain(worker)
        with factory() as session:
            assert session.scalar(select(func.count()).select_from(SourceDocument)) == 0
            statuses = session.scalars(select(ProcessingJob.status).where(ProcessingJob.stage == "FETCH_MESSAGE"))
            assert list(statuses) == ["SUCCEEDED"] * 3
    finally:
        engine.dispose()


def test_email_with_several_orders_creates_one_document_each(tmp_path: Path) -> None:
    mailbox = FakeMailbox()
    mailbox.deliver(order_email(attachments=(("PO-1.pdf", pdf_bytes()), ("PO-2.pdf", pdf_bytes(text="Second")))))
    engine, factory, sync, worker, storage = create_services(tmp_path, mailbox)
    try:
        sync.sync()
        drain(worker)
        with factory() as session:
            documents = session.scalars(select(SourceDocument).order_by(SourceDocument.id)).all()
            assert [d.original_filename for d in documents] == ["PO-1.pdf", "PO-2.pdf"]
            assert len({d.mail_part_key for d in documents}) == 2
            assert all(d.storage_key and storage.path_for(d.storage_key).exists() for d in documents)
            assert documents[0].file_sha256 != documents[1].file_sha256
    finally:
        engine.dispose()


def test_download_retry_does_not_redo_discovery_or_fetch(tmp_path: Path) -> None:
    mailbox = FakeMailbox()
    two_orders(mailbox)
    engine, factory, sync, worker, _storage = create_services(tmp_path, mailbox)
    try:
        assert sync.sync().status == "SUCCEEDED"
        assert worker.run_once() and worker.run_once()  # FETCH_MESSAGE for both emails
        mailbox.fail_next_fetch = MailGatewayError(
            "mail.unavailable", "The mail server could not be reached.", retryable=True
        )
        assert worker.run_once()  # DOWNLOAD of the first attachment fails temporarily
        with factory() as session:
            job = session.scalar(
                select(ProcessingJob).where(ProcessingJob.stage == "DOWNLOAD").order_by(ProcessingJob.id)
            )
            assert job.status == "RETRY_WAIT"
            assert job.last_error_code == "mail.unavailable"
        with factory.begin() as session:
            session.get(ProcessingJob, job.id).next_attempt_at = utc_database_now() - timedelta(seconds=1)
        drain(worker)
        with factory() as session:
            jobs = session.scalars(select(ProcessingJob)).all()
            retried = next(j for j in jobs if j.id == job.id)
            assert retried.status == "SUCCEEDED" and retried.attempt_count == 2
            assert all(j.attempt_count == 1 for j in jobs if j.stage == "FETCH_MESSAGE")
            assert session.scalar(select(func.count()).select_from(MailMessage)) == 2
    finally:
        engine.dispose()


def test_attachment_gone_before_download_fails_only_that_download(tmp_path: Path) -> None:
    mailbox = FakeMailbox()
    mailbox.deliver(order_email())
    engine, factory, sync, worker, _storage = create_services(tmp_path, mailbox)
    try:
        sync.sync()
        assert worker.run_once()  # FETCH_MESSAGE
        mailbox.emails[1] = order_email(attachments=())
        assert worker.run_once()  # DOWNLOAD
        with factory() as session:
            download = session.scalar(select(ProcessingJob).where(ProcessingJob.stage == "DOWNLOAD"))
            assert download.status == "FAILED" and download.last_error_code == "mail.part_missing"
            fetch = session.scalar(select(ProcessingJob).where(ProcessingJob.stage == "FETCH_MESSAGE"))
            assert fetch.status == "SUCCEEDED"
    finally:
        engine.dispose()


def test_marking_read_is_best_effort(tmp_path: Path) -> None:
    mailbox = FakeMailbox()
    mailbox.deliver(order_email())
    mailbox.fail_seen = MailGatewayError("mail.command_failed", "The mail server refused the request.")
    engine, factory, sync, worker, _storage = create_services(tmp_path, mailbox)
    try:
        sync.sync()
        drain(worker)
        assert mailbox.seen == set()
        with factory() as session:
            assert session.scalar(select(SourceDocument.storage_key)) is not None
    finally:
        engine.dispose()


def test_sync_failure_is_recorded_and_visible(tmp_path: Path) -> None:
    mailbox = FakeMailbox()
    mailbox.fail_list = MailGatewayError("mail.login_failed", "The mail server rejected the username or password.")
    engine, factory, sync, _worker, _storage = create_services(tmp_path, mailbox)
    try:
        result = sync.sync()
        assert result.status == "FAILED"
        assert result.error_code == "mail.login_failed"
        assert result.finished_at is not None
        assert sync.latest().status == "FAILED"
        with factory() as session:
            assert session.scalar(select(func.count()).select_from(MailMessage)) == 0
    finally:
        engine.dispose()


def test_rebuilt_folder_starts_over_from_the_look_back_window(tmp_path: Path) -> None:
    mailbox = FakeMailbox(uid_validity=7)
    mailbox.deliver(order_email())
    engine, factory, sync, _worker, _storage = create_services(tmp_path, mailbox)
    try:
        assert sync.sync().new_messages == 1
        mailbox.uid_validity = 8
        assert sync.sync().new_messages == 1
        assert mailbox.searches[-1]["uid_validity"] == 7  # The server reports a new version, so all UIDs are new.
        with factory() as session:
            assert sorted(session.scalars(select(MailMessage.uid_validity))) == [7, 8]
            assert session.scalar(select(func.count()).select_from(MailSyncRun)) == 2
    finally:
        engine.dispose()


def test_concurrent_sync_is_refused(tmp_path: Path) -> None:
    engine, _factory, sync, _worker, _storage = create_services(tmp_path, FakeMailbox())
    try:
        with sync.idle_guard() as idle:
            assert idle
            with pytest.raises(MailGatewayError) as error:
                sync.sync()
            assert error.value.code == "mail.sync_in_progress"
    finally:
        engine.dispose()


# ---- the IMAP/SMTP client against fake servers

SETTINGS = MailboxSettings(
    address=ADDRESS,
    username=ADDRESS,
    password="secret",
    imap_host="mail.example",
    imap_port=993,
    smtp_host="mail.example",
    smtp_port=465,
    folder="INBOX",
    sent_folder=None,
    timeout_seconds=5,
)


class FakeIMAP:
    def __init__(self) -> None:
        self.validity = 7
        self.uids = [3, 5, 9]
        self.commands: list[tuple] = []
        self.folders = [b'(\\HasNoChildren) "." "INBOX"', b'(\\HasNoChildren \\Sent) "." "INBOX.Sent"']
        self.appended: list[tuple] = []
        self.logged_out = False

    def __call__(self, host, port, *, ssl_context=None, timeout=None):
        assert (host, port, timeout) == ("mail.example", 993, 5)
        assert ssl_context is not None
        return self

    def login(self, user, password):
        if password != "secret":
            raise imaplib.IMAP4.error("AUTHENTICATIONFAILED")
        return "OK", [b"Logged in"]

    def select(self, mailbox, readonly=False):
        self.commands.append(("SELECT", mailbox, readonly))
        return "OK", [b"3"]

    def response(self, code):
        return code, [str(self.validity).encode()]

    def uid(self, command, *args):
        self.commands.append((command, *args))
        if command == "SEARCH":
            return "OK", [" ".join(str(uid) for uid in self.uids).encode()]
        if command == "FETCH":
            return "OK", [(b"9 (UID 9 BODY[] {5}", b"hello"), b")"]
        return "OK", [b""]

    def list(self):
        return "OK", self.folders

    def append(self, mailbox, flags, date_time, message):
        self.appended.append((mailbox, flags, message))
        return "OK", [b""]

    def logout(self):
        self.logged_out = True
        return "BYE", [b""]


class FakeSMTP:
    def __init__(self) -> None:
        self.sent: list[EmailMessage] = []
        self.refuse = False

    def __call__(self, host, port, *, context=None, timeout=None):
        assert (host, port, timeout) == ("mail.example", 465, 5)
        assert context is not None
        return self

    def login(self, user, password):
        if password != "secret":
            raise smtplib.SMTPAuthenticationError(535, b"Authentication failed")

    def send_message(self, message):
        if self.refuse:
            raise smtplib.SMTPRecipientsRefused({"buyer@example.com": (550, b"No such user")})
        self.sent.append(message)

    def quit(self):
        pass


@pytest.fixture
def servers(monkeypatch):
    imap, smtp = FakeIMAP(), FakeSMTP()
    monkeypatch.setattr(imaplib, "IMAP4_SSL", imap)
    monkeypatch.setattr(smtplib, "SMTP_SSL", smtp)
    return imap, smtp


def test_client_searches_recent_emails_first_then_continues_after_the_last_uid(servers) -> None:
    imap, _smtp = servers
    mailbox = ImapSmtpMailbox(SETTINGS)
    assert mailbox.list_new(after_uid=None, uid_validity=None, since=date(2026, 11, 1)) == (7, [3, 5, 9])
    assert imap.commands[0] == ("SELECT", '"INBOX"', True)
    assert imap.commands[1] == ("SEARCH", None, "SINCE", "01-Nov-2026", "NOT", "FROM", f'"{ADDRESS}"')
    imap.uids = [9]  # "10:*" still returns the newest email when nothing is newer.
    assert mailbox.list_new(after_uid=9, uid_validity=7, since=date(2026, 11, 1)) == (7, [])
    assert imap.commands[-1] == ("SEARCH", None, "UID", "10:*", "NOT", "FROM", f'"{ADDRESS}"')
    mailbox.list_new(after_uid=9, uid_validity=6, since=date(2026, 11, 1))
    assert imap.commands[-1][2] == "SINCE"
    assert imap.logged_out


def test_client_fetches_without_marking_read_and_detects_rebuilt_folders(servers) -> None:
    imap, _smtp = servers
    mailbox = ImapSmtpMailbox(SETTINGS)
    assert mailbox.fetch(7, 9) == b"hello"
    assert imap.commands[-1] == ("FETCH", "9", "(BODY.PEEK[])")
    mailbox.mark_seen(7, 9)
    assert imap.commands[-2] == ("SELECT", '"INBOX"', False)
    assert imap.commands[-1] == ("STORE", "9", "+FLAGS", "(\\Seen)")
    with pytest.raises(MailGatewayError) as error:
        mailbox.fetch(6, 9)
    assert error.value.code == "mail.folder_changed"


def test_client_reports_wrong_password_without_retrying(servers) -> None:
    mailbox = ImapSmtpMailbox(replace(SETTINGS, password="wrong"))
    for call in (
        lambda: mailbox.list_new(after_uid=None, uid_validity=None, since=date(2026, 11, 1)),
        lambda: mailbox.send(EmailMessage()),
    ):
        with pytest.raises(MailGatewayError) as error:
            call()
        assert error.value.code == "mail.login_failed" and not error.value.retryable


def test_client_sends_over_ssl_and_saves_a_read_copy_in_the_advertised_sent_folder(servers) -> None:
    imap, smtp = servers
    mailbox = ImapSmtpMailbox(SETTINGS)
    message = EmailMessage()
    message["To"] = "buyer@example.com"
    message.set_content("Hello")
    mailbox.send(message)
    assert smtp.sent == [message]
    mailbox.save_sent(message)
    mailbox.save_sent(message)
    assert [(folder, flags) for folder, flags, _raw in imap.appended] == [('"INBOX.Sent"', "(\\Seen)")] * 2
    smtp.refuse = True
    with pytest.raises(MailGatewayError) as error:
        mailbox.send(message)
    assert error.value.code == "mail.recipient_refused" and not error.value.retryable


def test_client_guesses_the_sent_folder_or_reports_it_missing(servers) -> None:
    imap, _smtp = servers
    imap.folders = [b'(\\HasNoChildren) "/" "INBOX"', b'(\\HasNoChildren) "/" "Sent Items"']
    mailbox = ImapSmtpMailbox(SETTINGS)
    mailbox.save_sent(EmailMessage())
    assert imap.appended[-1][0] == '"Sent Items"'
    imap.folders = [b'(\\HasNoChildren) "/" "INBOX"']
    with pytest.raises(MailGatewayError) as error:
        ImapSmtpMailbox(SETTINGS).save_sent(EmailMessage())
    assert error.value.code == "mail.sent_folder_missing"


def test_unreachable_server_is_retryable(monkeypatch) -> None:
    def refuse(*_args, **_kwargs):
        raise ConnectionRefusedError

    monkeypatch.setattr(imaplib, "IMAP4_SSL", refuse)
    monkeypatch.setattr(smtplib, "SMTP_SSL", refuse)
    mailbox = ImapSmtpMailbox(SETTINGS)
    for call in (lambda: mailbox.fetch(7, 1), lambda: mailbox.send(EmailMessage())):
        with pytest.raises(MailGatewayError) as error:
            call()
        assert error.value.code in ("mail.unavailable", "mail.send_failed") and error.value.retryable


# ---- settings and the API


def mail_settings(tmp_path: Path, **overrides) -> Settings:
    values = {
        "database_url": SecretStr("mysql+pymysql://mocked/db"),
        "processing_enabled": False,
        "document_storage_dir": tmp_path / "docs",
        "mail_address": ADDRESS,
        "mail_password": SecretStr("secret"),
        "mail_imap_host": "mail.example",
        "mail_smtp_host": "mail.example",
    }
    return Settings(**(values | overrides))


def test_missing_mail_settings_are_listed() -> None:
    assert Settings().mail_missing_settings() == [
        "APP_MAIL_ADDRESS",
        "APP_MAIL_PASSWORD",
        "APP_MAIL_IMAP_HOST",
        "APP_MAIL_SMTP_HOST",
    ]
    assert Settings(mail_address=ADDRESS, mail_imap_host="mail.example").mail_missing_settings() == [
        "APP_MAIL_PASSWORD",
        "APP_MAIL_SMTP_HOST",
    ]


@pytest.fixture
def fake_database(tmp_path: Path, monkeypatch):
    engine, factory = processing_test_database(tmp_path / "app.sqlite")

    class FakeDatabase:
        def __init__(self, _url):
            self.session_factory = factory

        def dispose(self):
            engine.dispose()

    monkeypatch.setattr(app_module, "Database", FakeDatabase)
    return factory


def test_mail_api_reports_status_and_syncs_on_request(tmp_path: Path, monkeypatch, fake_database) -> None:
    mailbox = FakeMailbox()
    two_orders(mailbox)
    created: list[MailboxSettings] = []
    monkeypatch.setattr(app_module, "ImapSmtpMailbox", lambda settings: created.append(settings) or mailbox)
    app = app_module.create_app(mail_settings(tmp_path))
    assert created[0].username == ADDRESS and created[0].folder == "INBOX"
    assert set(app.state.processing_worker._handlers) == {"FETCH_MESSAGE", "DOWNLOAD", *EMAIL_STAGES}
    with TestClient(app) as client:
        status = client.get("/api/v1/mail/status").json()
        assert status == {
            "configured": True,
            "address": ADDRESS,
            "folder": "INBOX",
            "missingSettings": [],
            "lastSync": None,
        }
        sync = client.post("/api/v1/mail/sync")
        assert sync.status_code == 202 and sync.json()["newMessages"] == 2
        assert client.get("/api/v1/mail/status").json()["lastSync"]["status"] == "SUCCEEDED"
        mailbox.fail_list = MailGatewayError(
            "mail.unavailable", "The mail server could not be reached.", retryable=True
        )
        failed = client.post("/api/v1/mail/sync")
        assert failed.status_code == 502
        # Server errors are never detailed in the response; the recorded run explains the failure.
        last = client.get("/api/v1/mail/status").json()["lastSync"]
        assert last["errorCode"] == "mail.unavailable"
        assert last["errorMessage"] == "The mail server could not be reached."


def test_mail_api_without_settings_explains_what_is_missing(tmp_path: Path, fake_database) -> None:
    app = app_module.create_app(mail_settings(tmp_path, mail_password=None, mail_smtp_host=None))
    assert not {"FETCH_MESSAGE", "DOWNLOAD", *EMAIL_STAGES} & set(app.state.processing_worker._handlers)
    with TestClient(app) as client:
        status = client.get("/api/v1/mail/status").json()
        assert status["configured"] is False
        assert status["missingSettings"] == ["APP_MAIL_PASSWORD", "APP_MAIL_SMTP_HOST"]
        response = client.post("/api/v1/mail/sync")
        assert response.status_code == 503


def test_app_registers_every_stage_with_mail_and_ai(tmp_path: Path, monkeypatch, fake_database) -> None:
    monkeypatch.setattr(app_module, "OpenAICompatibleJsonClient", lambda **kwargs: FakeAI([]))
    monkeypatch.setattr(app_module, "ImapSmtpMailbox", lambda settings: FakeMailbox())
    app = app_module.create_app(mail_settings(tmp_path, ai_api_key=SecretStr("fake"), ai_model="fake"))
    assert set(app.state.processing_worker._handlers) == {
        "FETCH_MESSAGE",
        "DOWNLOAD",
        "IDENTIFY",
        "EXTRACT",
        *EMAIL_STAGES,
    }
    with TestClient(app) as client:
        assert "/api/v1/mail/sync" in app.openapi()["paths"]
        assert client.get("/health").status_code == 200


@pytest.mark.parametrize(
    ("filename", "contents"), [("order.docx", docx_bytes()), ("order.xlsx", xlsx_bytes())], ids=["docx", "xlsx"]
)
def test_office_email_attachments_are_downloaded_for_the_shared_pipeline(tmp_path: Path, filename, contents) -> None:
    mailbox = FakeMailbox()
    mailbox.deliver(order_email(attachments=((filename, contents),)))
    engine, factory, sync, worker, storage = create_services(tmp_path, mailbox)
    try:
        sync.sync()
        drain(worker)
        with factory() as session:
            document = session.scalar(select(SourceDocument))
            assert document.original_filename == filename
            assert storage.path_for(document.storage_key).read_bytes() == contents
            assert session.scalar(select(ProcessingJob.id).where(ProcessingJob.stage == "IDENTIFY")) is not None
    finally:
        engine.dispose()
