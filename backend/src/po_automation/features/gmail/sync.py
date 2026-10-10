"""Explicit Gmail discovery runs, idempotent message records and fetch job creation."""

from collections.abc import Generator
from contextlib import contextmanager
from dataclasses import dataclass
from threading import Lock
from time import sleep
from typing import Any

from sqlalchemy import select
from sqlalchemy.dialects.mysql import insert as mysql_insert
from sqlalchemy.orm import Session, sessionmaker

from ...infra.database.models.gmail import GmailConnection, GmailMessage, GmailSyncRun
from ..processing.service import ProcessingService, utc_database_now
from .client import GoogleGatewayError
from .oauth import GmailOAuth


@dataclass(frozen=True)
class SyncSummary:
    run_id: int
    status: str
    pages_fetched: int
    messages_discovered: int
    new_messages: int
    error_code: str | None = None
    error_message: str | None = None


class GmailSyncService:
    """Synchronization discovers mail only; a worker downloads and classifies later."""

    def __init__(
        self,
        factory: sessionmaker[Session],
        oauth: GmailOAuth,
        processing: ProcessingService,
        *,
        query: str,
        page_size: int = 25,
        max_pages: int = 10,
    ) -> None:
        if not query.strip():
            raise ValueError("Gmail search query must not be blank")
        self.factory, self.oauth, self.processing = factory, oauth, processing
        self.query, self.page_size, self.max_pages = query, page_size, max_pages
        self._sync_lock = Lock()

    @contextmanager
    def idle_guard(self) -> Generator[bool]:
        """Prevent a demo reset from running during Gmail discovery."""
        acquired = self._sync_lock.acquire(blocking=False)
        try:
            yield acquired
        finally:
            if acquired:
                self._sync_lock.release()

    def latest(self, connection_id: int) -> SyncSummary | None:
        with self.factory() as session:
            run = session.scalar(
                select(GmailSyncRun)
                .where(GmailSyncRun.connection_id == connection_id)
                .order_by(GmailSyncRun.id.desc())
                .limit(1)
            )
            return self._summary(run) if run is not None else None

    @staticmethod
    def _summary(run: GmailSyncRun) -> SyncSummary:
        return SyncSummary(
            run_id=run.id,
            status=run.status,
            pages_fetched=run.pages_fetched,
            messages_discovered=run.messages_discovered,
            new_messages=run.new_messages,
            error_code=run.error_code,
            error_message=run.error_message,
        )

    def _persist_page(self, run_id: int, connection_id: int, messages: list[Any], next_token: str | None) -> None:
        seen: set[str] = set()
        with self.factory.begin() as session:
            run = session.get(GmailSyncRun, run_id)
            if run is None:
                raise RuntimeError("Sync run disappeared")
            for item in messages:
                if not isinstance(item, dict) or not isinstance(item.get("id"), str) or not item["id"]:
                    raise GoogleGatewayError(
                        "gmail.invalid_message_list", "Gmail returned invalid message identities.", retryable=True
                    )
                message_id = item["id"]
                if len(message_id) > 128:
                    raise GoogleGatewayError(
                        "gmail.invalid_message_list", "Gmail returned an invalid message identifier."
                    )
                if message_id in seen:
                    continue
                seen.add(message_id)
                statement = select(GmailMessage).where(
                    GmailMessage.connection_id == connection_id,
                    GmailMessage.gmail_message_id == message_id,
                )
                message = session.scalar(statement)
                if message is None and session.get_bind().dialect.name == "mysql":
                    insert = mysql_insert(GmailMessage).values(
                        connection_id=connection_id,
                        first_seen_sync_run_id=run_id,
                        gmail_message_id=message_id,
                    )
                    session.execute(insert.on_duplicate_key_update(id=GmailMessage.id))
                    # rowcount differs by driver settings; fetch first_seen_run rather than trust rowcount.
                    message = session.scalar(statement.with_for_update())
                    if message is None:
                        raise RuntimeError("Unable to locate discovered Gmail message")
                    if message.first_seen_sync_run_id == run_id:
                        run.new_messages += 1
                elif message is None:
                    message = GmailMessage(
                        connection_id=connection_id, first_seen_sync_run_id=run_id, gmail_message_id=message_id
                    )
                    session.add(message)
                    session.flush()
                    run.new_messages += 1
                # Existing messages retain their job and retry history, without restarting it.
                self.processing.enqueue_in_session(session, "FETCH_MESSAGE", gmail_message_record_id=message.id)
            run.messages_discovered += len(seen)
            run.pages_fetched += 1
            run.next_page_token = next_token

    def _list_page(self, connection_id: int, params: dict[str, str | int]) -> dict[str, Any]:
        # Short local POC backoff for temporary Gmail discovery failures. A sync
        # run remains persisted; the operator can re-run it if the retries fail.
        for attempt in range(3):
            try:
                return self.oauth.gmail_json(connection_id, "/messages", params=params)
            except GoogleGatewayError as exc:
                if not exc.retryable or attempt == 2:
                    raise
                sleep(0.5 if attempt == 0 else 1.5)
        raise RuntimeError("Unreachable Gmail retry state")

    def sync(self) -> SyncSummary:
        if not self._sync_lock.acquire(blocking=False):
            raise GoogleGatewayError("gmail.sync_in_progress", "A Gmail synchronization is already running.")
        try:
            return self._run_sync()
        finally:
            self._sync_lock.release()

    def _run_sync(self) -> SyncSummary:
        account = self.oauth.current()
        if account is None:
            raise GoogleGatewayError("gmail.disconnected", "Connect Gmail before synchronizing.")
        with self.factory.begin() as session:
            last_run = session.scalar(
                select(GmailSyncRun)
                .where(
                    GmailSyncRun.connection_id == account.id,
                    GmailSyncRun.gmail_query == self.query,
                )
                .order_by(GmailSyncRun.id.desc())
                .limit(1)
                .with_for_update()
            )
            if last_run is not None and last_run.status == "RUNNING":
                last_run.status = "PARTIAL" if last_run.pages_fetched else "FAILED"
                last_run.error_code = "gmail.interrupted"
                last_run.error_message = "Previous synchronization stopped before it completed."
                last_run.finished_at = utc_database_now()
            resume_token = (
                last_run.next_page_token if last_run is not None and last_run.status in ("PARTIAL", "FAILED") else None
            )
            run = GmailSyncRun(
                connection_id=account.id,
                gmail_query=self.query,
                status="RUNNING",
                next_page_token=resume_token,
            )
            session.add(run)
            session.flush()
            run_id = run.id
        page_token: str | None = resume_token
        try:
            for _ in range(self.max_pages):
                params: dict[str, str | int] = {"q": self.query, "maxResults": self.page_size}
                if page_token is not None:
                    params["pageToken"] = page_token
                page = self._list_page(account.id, params)
                messages = page.get("messages", [])
                if not isinstance(messages, list):
                    raise GoogleGatewayError(
                        "gmail.invalid_message_list", "Gmail returned an invalid message list.", retryable=True
                    )
                next_token = page.get("nextPageToken")
                if next_token is None or next_token == "":
                    self._persist_page(run_id, account.id, messages, None)
                    page_token = None
                    break
                if not isinstance(next_token, str) or len(next_token) > 2048:
                    raise GoogleGatewayError(
                        "gmail.invalid_page_token", "Gmail returned an invalid page cursor.", retryable=True
                    )
                if next_token == page_token:
                    raise GoogleGatewayError(
                        "gmail.invalid_page_token", "Gmail pagination did not advance.", retryable=True
                    )
                self._persist_page(run_id, account.id, messages, next_token)
                page_token = next_token
        except GoogleGatewayError as exc:
            with self.factory.begin() as session:
                run = session.get(GmailSyncRun, run_id)
                assert run is not None
                run.status = "PARTIAL" if run.pages_fetched or run.next_page_token else "FAILED"
                run.error_code = exc.code
                run.error_message = exc.message
                run.http_status = exc.http_status
                if exc.http_status == 400 and page_token:
                    # A stale Gmail cursor must not poison all future syncs.
                    run.next_page_token = None
                run.finished_at = utc_database_now()
                session.flush()
                return self._summary(run)
        with self.factory.begin() as session:
            run = session.get(GmailSyncRun, run_id)
            assert run is not None
            run.status = "PARTIAL" if page_token is not None else "SUCCEEDED"
            run.next_page_token = page_token
            if page_token is not None:
                run.error_code = "gmail.page_limit"
                run.error_message = "Gmail sync reached its configured page limit. Narrow the search query."
            run.finished_at = utc_database_now()
            if run.status == "SUCCEEDED":
                connection = session.get(GmailConnection, account.id)
                if connection is not None:
                    connection.last_synced_at = run.finished_at
            session.flush()
            return self._summary(run)
