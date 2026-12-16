"""Explicit mailbox sync runs: record each new email once and queue it for download."""

from collections.abc import Generator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import date, timedelta
from threading import Lock

from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from ...infra.database.models.mail import MailMessage, MailSyncRun
from ..processing.service import ProcessingService, utc_database_now
from .client import Mailbox, MailGatewayError


@dataclass(frozen=True)
class SyncSummary:
    run_id: int
    status: str
    messages_discovered: int
    new_messages: int
    finished_at: str | None = None
    error_code: str | None = None
    error_message: str | None = None


class MailSyncService:
    """A sync only discovers emails; the worker downloads attachments and classifies them afterwards."""

    def __init__(
        self,
        factory: sessionmaker[Session],
        mailbox: Mailbox,
        processing: ProcessingService,
        *,
        address: str,
        folder: str,
        sync_days: int,
    ) -> None:
        self.factory, self.mailbox, self.processing = factory, mailbox, processing
        self.address, self.folder, self.sync_days = address, folder, sync_days
        self._sync_lock = Lock()

    @contextmanager
    def idle_guard(self) -> Generator[bool]:
        """Prevent a demo reset from running during a sync."""
        acquired = self._sync_lock.acquire(blocking=False)
        try:
            yield acquired
        finally:
            if acquired:
                self._sync_lock.release()

    @staticmethod
    def _summary(run: MailSyncRun) -> SyncSummary:
        return SyncSummary(
            run_id=run.id,
            status=run.status,
            messages_discovered=run.messages_discovered,
            new_messages=run.new_messages,
            finished_at=run.finished_at.isoformat() + "Z" if run.finished_at is not None else None,
            error_code=run.error_code,
            error_message=run.error_message,
        )

    def latest(self) -> SyncSummary | None:
        with self.factory() as session:
            run = session.scalar(
                select(MailSyncRun)
                .where(MailSyncRun.mailbox == self.address, MailSyncRun.folder == self.folder)
                .order_by(MailSyncRun.id.desc())
                .limit(1)
            )
            return self._summary(run) if run is not None else None

    def sync(self) -> SyncSummary:
        if not self._sync_lock.acquire(blocking=False):
            raise MailGatewayError("mail.sync_in_progress", "An email sync is already running.")
        try:
            return self._run_sync()
        finally:
            self._sync_lock.release()

    def _position(self, session: Session) -> tuple[int | None, int | None]:
        """The folder version and the highest email number already recorded for it."""
        latest = session.scalar(
            select(MailMessage.uid_validity)
            .where(MailMessage.mailbox == self.address, MailMessage.folder == self.folder)
            .order_by(MailMessage.id.desc())
            .limit(1)
        )
        if latest is None:
            return None, None
        highest = session.scalar(
            select(func.max(MailMessage.uid)).where(
                MailMessage.mailbox == self.address,
                MailMessage.folder == self.folder,
                MailMessage.uid_validity == latest,
            )
        )
        return latest, highest

    def _run_sync(self) -> SyncSummary:
        with self.factory.begin() as session:
            run = MailSyncRun(mailbox=self.address, folder=self.folder, status="RUNNING")
            session.add(run)
            session.flush()
            run_id = run.id
            uid_validity, after_uid = self._position(session)
        try:
            validity, numbers = self.mailbox.list_new(
                after_uid=after_uid,
                uid_validity=uid_validity,
                since=date.today() - timedelta(days=self.sync_days),
            )
        except MailGatewayError as exc:
            with self.factory.begin() as session:
                run = session.get(MailSyncRun, run_id)
                assert run is not None
                run.status = "FAILED"
                run.error_code = exc.code
                run.error_message = exc.message
                run.finished_at = utc_database_now()
                session.flush()
                return self._summary(run)
        with self.factory.begin() as session:
            run = session.get(MailSyncRun, run_id)
            assert run is not None
            for uid in numbers:
                message = session.scalar(
                    select(MailMessage).where(
                        MailMessage.mailbox == self.address,
                        MailMessage.folder == self.folder,
                        MailMessage.uid_validity == validity,
                        MailMessage.uid == uid,
                    )
                )
                if message is None:
                    message = MailMessage(
                        first_seen_sync_run_id=run_id,
                        mailbox=self.address,
                        folder=self.folder,
                        uid_validity=validity,
                        uid=uid,
                    )
                    session.add(message)
                    session.flush()
                    run.new_messages += 1
                # An email already recorded keeps its job and retry history.
                self.processing.enqueue_in_session(session, "FETCH_MESSAGE", mail_message_id=message.id)
            run.messages_discovered = len(numbers)
            run.status = "SUCCEEDED"
            run.finished_at = utc_database_now()
            session.flush()
            return self._summary(run)
