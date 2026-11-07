"""An in-memory mailbox and email builders for offline tests of syncing, processing and replies."""

from datetime import date
from email import message_from_bytes, policy
from email.message import EmailMessage
from email.utils import formatdate, parseaddr
from pathlib import Path

from document_fixtures import pdf_bytes
from processing_fixtures import processing_test_database

from po_automation.features.documents.storage import LocalDocumentStorage
from po_automation.features.mail.client import MailGatewayError
from po_automation.features.mail.pipeline import MailProcessingPipeline
from po_automation.features.mail.sync import MailSyncService
from po_automation.features.processing.service import ProcessingService
from po_automation.features.processing.worker import ProcessingWorker

ADDRESS = "orders@henkel.example"
FOLDER = "INBOX"


def order_email(
    *,
    sender: str = "Buyer <buyer@example.com>",
    subject: str = "Order attachment",
    message_id: str = "<msg1@buyer.example>",
    references: str | None = None,
    attachments: tuple[tuple[str, bytes], ...] | None = None,
) -> bytes:
    message = EmailMessage()
    message["From"] = sender
    message["To"] = ADDRESS
    message["Subject"] = subject
    message["Date"] = formatdate(1760000000, usegmt=True)
    message["Message-ID"] = message_id
    if references:
        message["References"] = references
    message.set_content("Please find our purchase order attached.")
    for filename, data in attachments if attachments is not None else (("purchase-order.pdf", pdf_bytes()),):
        subtype = "pdf" if filename.lower().endswith(".pdf") else "octet-stream"
        message.add_attachment(data, maintype="application", subtype=subtype, filename=filename)
    return message.as_bytes()


class FakeMailbox:
    """Implements the Mailbox protocol over a dictionary of raw emails keyed by IMAP UID."""

    def __init__(self, *, uid_validity: int = 7, skip_own: bool = True) -> None:
        self.uid_validity = uid_validity
        self.skip_own = skip_own
        self.emails: dict[int, bytes] = {}
        self.seen: set[int] = set()
        self.sent: list[EmailMessage] = []
        self.saved: list[EmailMessage] = []
        self.searches: list[dict[str, object]] = []
        self.fail_list: MailGatewayError | None = None
        self.fail_next_fetch: MailGatewayError | None = None
        self.fail_seen: MailGatewayError | None = None
        self.fail_send: MailGatewayError | None = None
        self.fail_save: MailGatewayError | None = None

    def deliver(self, raw: bytes) -> int:
        uid = max(self.emails, default=0) + 1
        self.emails[uid] = raw
        return uid

    def list_new(self, *, after_uid: int | None, uid_validity: int | None, since: date) -> tuple[int, list[int]]:
        self.searches.append({"after_uid": after_uid, "uid_validity": uid_validity, "since": since})
        if self.fail_list is not None:
            raise self.fail_list
        start = after_uid if after_uid is not None and uid_validity == self.uid_validity else 0
        numbers = []
        for uid in sorted(self.emails):
            sender = parseaddr(str(message_from_bytes(self.emails[uid], policy=policy.default)["From"]))[1]
            if uid > start and not (self.skip_own and sender.lower() == ADDRESS):
                numbers.append(uid)
        return self.uid_validity, numbers

    def fetch(self, uid_validity: int, uid: int) -> bytes:
        if self.fail_next_fetch is not None:
            error, self.fail_next_fetch = self.fail_next_fetch, None
            raise error
        if uid_validity != self.uid_validity:
            raise MailGatewayError("mail.folder_changed", "The mail folder was rebuilt; sync again.")
        if uid not in self.emails:
            raise MailGatewayError("mail.message_missing", "The email is no longer in the mail folder.")
        return self.emails[uid]

    def mark_seen(self, uid_validity: int, uid: int) -> None:
        if self.fail_seen is not None:
            raise self.fail_seen
        if uid_validity == self.uid_validity:
            self.seen.add(uid)

    def send(self, message: EmailMessage) -> None:
        if self.fail_send is not None:
            raise self.fail_send
        self.sent.append(message)

    def save_sent(self, message: EmailMessage) -> None:
        if self.fail_save is not None:
            raise self.fail_save
        self.saved.append(message)


def create_services(tmp_path: Path, mailbox: FakeMailbox):
    engine, factory = processing_test_database(tmp_path / "mail.sqlite")
    processing = ProcessingService(factory)
    storage = LocalDocumentStorage(tmp_path / "documents", max_upload_bytes=20971520)
    sync = MailSyncService(factory, mailbox, processing, address=ADDRESS, folder=FOLDER, sync_days=7)
    worker = ProcessingWorker(processing)
    pipeline = MailProcessingPipeline(factory, mailbox, storage, processing, address=ADDRESS)
    for stage, handler in pipeline.handlers().items():
        worker.register(stage, handler)
    return engine, factory, sync, worker, storage


def drain(worker: ProcessingWorker, limit: int = 40) -> None:
    for _ in range(limit):
        if not worker.run_once():
            return
    raise AssertionError("The worker did not become idle.")
