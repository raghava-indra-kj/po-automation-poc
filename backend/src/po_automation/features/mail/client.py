"""The one configured mailbox: IMAP to read purchase orders, SMTP to send customer emails."""

import imaplib
import logging
import re
import smtplib
import ssl
import time
from collections.abc import Generator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import date
from email.message import EmailMessage
from typing import Protocol

logger = logging.getLogger(__name__)

# Folder names servers commonly use for sent mail, tried when none is configured or advertised.
SENT_FOLDER_GUESSES = ("Sent", "INBOX.Sent", "Sent Items", "Sent Messages", "INBOX.Sent Items")


class MailGatewayError(Exception):
    """A mailbox failure with a stable code; `retryable` says whether trying again later can help."""

    def __init__(self, code: str, message: str, *, retryable: bool = False) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.retryable = retryable


@dataclass(frozen=True, slots=True)
class MailboxSettings:
    address: str
    username: str
    password: str
    imap_host: str
    imap_port: int
    smtp_host: str
    smtp_port: int
    folder: str
    sent_folder: str | None
    timeout_seconds: float


class Mailbox(Protocol):
    def list_new(self, *, after_uid: int | None, uid_validity: int | None, since: date) -> tuple[int, list[int]]:
        """The folder's version and the numbers of new emails not sent by this mailbox, oldest first."""
        ...

    def fetch(self, uid_validity: int, uid: int) -> bytes:
        """The complete raw email, without marking it as read."""
        ...

    def mark_seen(self, uid_validity: int, uid: int) -> None: ...

    def send(self, message: EmailMessage) -> None: ...

    def save_sent(self, message: EmailMessage) -> None:
        """Keep a copy in the Sent folder, as a mail program would."""
        ...


def _quote(name: str) -> str:
    return '"' + name.replace("\\", "\\\\").replace('"', '\\"') + '"'


def _imap_date(day: date) -> str:
    return f"{day.day:02d}-{('Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec')[day.month - 1]}-{day.year}"


def _check(status: str, what: str, *, retryable: bool = True) -> None:
    if status != "OK":
        raise MailGatewayError("mail.command_failed", f"The mail server refused to {what}.", retryable=retryable)


class ImapSmtpMailbox:
    """Short connections per operation: nothing is held open between syncs or sends."""

    def __init__(self, settings: MailboxSettings) -> None:
        self.settings = settings
        self._sent_folder = settings.sent_folder

    @staticmethod
    def _tls() -> ssl.SSLContext:
        # Certificates are always verified; there is no option to turn this off.
        return ssl.create_default_context()

    @contextmanager
    def _imap(self) -> Generator[imaplib.IMAP4]:
        settings = self.settings
        try:
            if settings.imap_port == 143:
                connection: imaplib.IMAP4 = imaplib.IMAP4(
                    settings.imap_host, settings.imap_port, timeout=settings.timeout_seconds
                )
                connection.starttls(ssl_context=self._tls())
            else:
                connection = imaplib.IMAP4_SSL(
                    settings.imap_host,
                    settings.imap_port,
                    ssl_context=self._tls(),
                    timeout=settings.timeout_seconds,
                )
        except (OSError, imaplib.IMAP4.error) as exc:
            raise MailGatewayError("mail.unavailable", "The mail server could not be reached.", retryable=True) from exc
        try:
            try:
                connection.login(settings.username, settings.password)
            except imaplib.IMAP4.error as exc:
                raise MailGatewayError(
                    "mail.login_failed", "The mail server rejected the username or password."
                ) from exc
            yield connection
        except (OSError, imaplib.IMAP4.abort) as exc:
            raise MailGatewayError(
                "mail.unavailable", "The connection to the mail server was lost.", retryable=True
            ) from exc
        except imaplib.IMAP4.error as exc:
            raise MailGatewayError(
                "mail.command_failed", "The mail server refused the request.", retryable=True
            ) from exc
        finally:
            try:
                connection.logout()
            except OSError, imaplib.IMAP4.error:
                pass

    def _select(self, connection: imaplib.IMAP4, *, readonly: bool) -> int:
        status, _ = connection.select(_quote(self.settings.folder), readonly=readonly)
        if status != "OK":
            raise MailGatewayError("mail.folder_missing", f"The mail folder {self.settings.folder!r} does not exist.")
        _, data = connection.response("UIDVALIDITY")
        try:
            return int(data[0])
        except (TypeError, ValueError, IndexError) as exc:
            raise MailGatewayError(
                "mail.invalid_response", "The mail server did not report the folder version.", retryable=True
            ) from exc

    def list_new(self, *, after_uid: int | None, uid_validity: int | None, since: date) -> tuple[int, list[int]]:
        with self._imap() as connection:
            validity = self._select(connection, readonly=True)
            criteria = ["NOT", "FROM", _quote(self.settings.address)]
            continuing = after_uid is not None and uid_validity == validity
            if continuing:
                criteria = ["UID", f"{after_uid + 1}:*", *criteria]
            else:
                criteria = ["SINCE", _imap_date(since), *criteria]
            status, data = connection.uid("SEARCH", None, *criteria)
            _check(status, "search the folder")
            numbers = sorted({int(value) for value in (data[0] or b"").split()})
            # "n:*" always includes the newest email, even when it is older than n.
            if continuing:
                numbers = [number for number in numbers if number > (after_uid or 0)]
            return validity, numbers

    def fetch(self, uid_validity: int, uid: int) -> bytes:
        with self._imap() as connection:
            if self._select(connection, readonly=True) != uid_validity:
                raise MailGatewayError("mail.folder_changed", "The mail folder was rebuilt; sync again.")
            status, data = connection.uid("FETCH", str(uid), "(BODY.PEEK[])")
            _check(status, "read the email")
            for part in data or []:
                if isinstance(part, tuple) and len(part) == 2 and isinstance(part[1], bytes):
                    return part[1]
            raise MailGatewayError("mail.message_missing", "The email is no longer in the mail folder.")

    def mark_seen(self, uid_validity: int, uid: int) -> None:
        with self._imap() as connection:
            if self._select(connection, readonly=False) != uid_validity:
                return
            status, _ = connection.uid("STORE", str(uid), "+FLAGS", "(\\Seen)")
            _check(status, "mark the email as read")

    @contextmanager
    def _smtp(self) -> Generator[smtplib.SMTP]:
        settings = self.settings
        try:
            if settings.smtp_port == 465:
                connection: smtplib.SMTP = smtplib.SMTP_SSL(
                    settings.smtp_host, settings.smtp_port, context=self._tls(), timeout=settings.timeout_seconds
                )
            else:
                connection = smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=settings.timeout_seconds)
                connection.starttls(context=self._tls())
        except (OSError, smtplib.SMTPException) as exc:
            raise MailGatewayError(
                "mail.unavailable", "The outgoing mail server could not be reached.", retryable=True
            ) from exc
        try:
            try:
                connection.login(settings.username, settings.password)
            except smtplib.SMTPAuthenticationError as exc:
                raise MailGatewayError(
                    "mail.login_failed", "The outgoing mail server rejected the username or password."
                ) from exc
            yield connection
        finally:
            try:
                connection.quit()
            except OSError, smtplib.SMTPException:
                pass

    def send(self, message: EmailMessage) -> None:
        try:
            with self._smtp() as connection:
                connection.send_message(message)
        except smtplib.SMTPRecipientsRefused as exc:
            raise MailGatewayError("mail.recipient_refused", "The mail server refused the recipient address.") from exc
        except (smtplib.SMTPException, OSError) as exc:
            raise MailGatewayError("mail.send_failed", "The email could not be sent.", retryable=True) from exc

    def _find_sent_folder(self, connection: imaplib.IMAP4) -> str | None:
        status, entries = connection.list()
        if status != "OK":
            return None
        names: list[str] = []
        for entry in entries or []:
            if not isinstance(entry, bytes):
                continue
            line = entry.decode("utf-8", "replace")
            match = re.match(r'\((?P<flags>[^)]*)\)\s+(?:"[^"]*"|NIL)\s+(?P<name>.+)$', line)
            if not match:
                continue
            name = match.group("name").strip()
            if name.startswith('"') and name.endswith('"'):
                name = name[1:-1].replace('\\"', '"').replace("\\\\", "\\")
            if "\\sent" in match.group("flags").lower():
                return name
            names.append(name)
        return next((guess for guess in SENT_FOLDER_GUESSES if guess in names), None)

    def save_sent(self, message: EmailMessage) -> None:
        with self._imap() as connection:
            folder = self._sent_folder or self._find_sent_folder(connection)
            if folder is None:
                raise MailGatewayError("mail.sent_folder_missing", "No Sent folder was found on the mail server.")
            self._sent_folder = folder
            status, _ = connection.append(
                _quote(folder), "(\\Seen)", imaplib.Time2Internaldate(time.time()), message.as_bytes()
            )
            _check(status, "save the sent email", retryable=False)
