"""Google OAuth with browser-bound signed state and encrypted saved credentials."""

import base64
import hashlib
import hmac
import secrets
import time
from dataclasses import dataclass
from datetime import timedelta
from typing import Any
from urllib.parse import urlencode

from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from ...infra.database.models.gmail import GmailConnection
from ..processing.service import utc_database_now
from .client import (
    AUTH_URL,
    GMAIL_SCOPE,
    GMAIL_SEND_SCOPE,
    GMAIL_URL,
    OAUTH_SCOPES,
    TOKEN_URL,
    USER_INFO_URL,
    GoogleGateway,
    GoogleGatewayError,
)

STATE_LIFETIME_SECONDS = 600


@dataclass(frozen=True)
class GmailAccount:
    id: int
    email: str
    status: str


class GmailOAuth:
    """No application users. One locally connected Google account at a time."""

    def __init__(
        self,
        factory: sessionmaker[Session],
        gateway: GoogleGateway,
        *,
        client_id: str,
        client_secret: str,
        redirect_uri: str,
        encryption_key: str,
    ) -> None:
        self.factory = factory
        self.gateway = gateway
        self.client_id = client_id
        self.client_secret = client_secret
        self.redirect_uri = redirect_uri
        self.fernet = Fernet(encryption_key.encode("ascii"))
        self.state_key = hashlib.sha256(base64.urlsafe_b64decode(encryption_key) + b"gmail-oauth-state").digest()

    def new_state(self) -> tuple[str, str]:
        nonce = secrets.token_urlsafe(32)
        timestamp = str(int(time.time()))
        data = f"{timestamp}.{nonce}"
        signature = hmac.new(self.state_key, data.encode(), hashlib.sha256).hexdigest()
        return f"{data}.{signature}", nonce

    def verify_state(self, state: str, cookie_nonce: str | None) -> bool:
        try:
            timestamp, nonce, signature = state.split(".")
            sent_at = int(timestamp)
            now = int(time.time())
            if not cookie_nonce or sent_at > now + 30 or not 0 <= now - sent_at <= STATE_LIFETIME_SECONDS:
                return False
            expected = hmac.new(self.state_key, f"{timestamp}.{nonce}".encode(), hashlib.sha256).hexdigest()
            return hmac.compare_digest(nonce, cookie_nonce) and hmac.compare_digest(signature, expected)
        except ValueError, AttributeError:
            return False

    def authorization_url(self, state: str) -> str:
        query = urlencode(
            {
                "response_type": "code",
                "client_id": self.client_id,
                "redirect_uri": self.redirect_uri,
                "scope": " ".join(OAUTH_SCOPES),
                "access_type": "offline",
                "prompt": "consent",
                "state": state,
            }
        )
        return f"{AUTH_URL}?{query}"

    def _exchange(self, *, code: str | None = None, refresh_token: str | None = None) -> dict[str, Any]:
        form = {"client_id": self.client_id, "client_secret": self.client_secret}
        if code is not None:
            form.update({"code": code, "redirect_uri": self.redirect_uri, "grant_type": "authorization_code"})
        elif refresh_token is not None:
            form.update({"refresh_token": refresh_token, "grant_type": "refresh_token"})
        else:
            raise ValueError("No authorization grant provided")
        return self.gateway.request("POST", TOKEN_URL, form=form)

    def complete_authorization(self, code: str) -> GmailAccount:
        token = self._exchange(code=code)
        access = token.get("access_token")
        refresh = token.get("refresh_token")
        granted = str(token.get("scope", "")).split()
        if not isinstance(access, str) or not access or not {GMAIL_SCOPE, GMAIL_SEND_SCOPE}.issubset(granted):
            raise GoogleGatewayError(
                "gmail.invalid_token", "Gmail permission to read messages and send replies was not granted."
            )
        user = self.gateway.request("GET", USER_INFO_URL, access_token=access)
        account_id, email = user.get("sub"), user.get("email")
        if (
            not isinstance(account_id, str)
            or not account_id
            or not isinstance(email, str)
            or not email
            or user.get("email_verified") is not True
        ):
            raise GoogleGatewayError("gmail.invalid_profile", "Unable to verify the Google account.")
        expires = token.get("expires_in", 3600)
        if not isinstance(expires, int) or expires <= 0:
            raise GoogleGatewayError("gmail.invalid_token", "Google returned an invalid token expiry.")
        with self.factory.begin() as session:
            current = session.scalar(
                select(GmailConnection).where(GmailConnection.google_account_id == account_id).with_for_update()
            )
            if current is not None and not refresh:
                if not current.refresh_token_encrypted:
                    raise GoogleGatewayError(
                        "gmail.missing_refresh_token", "Google did not provide offline access. Reconnect with consent."
                    )
                refresh_encrypted = current.refresh_token_encrypted
            elif isinstance(refresh, str) and refresh:
                refresh_encrypted = self.fernet.encrypt(refresh.encode()).decode()
            else:
                raise GoogleGatewayError(
                    "gmail.missing_refresh_token", "Google did not provide offline access. Reconnect with consent."
                )
            # Local POC: exactly one connection has usable credentials at a time.
            for previous in session.scalars(
                select(GmailConnection).where(GmailConnection.status != "DISCONNECTED").with_for_update()
            ):
                if previous.google_account_id != account_id:
                    previous.status = "DISCONNECTED"
                    previous.access_token_encrypted = None
                    previous.refresh_token_encrypted = None
                    previous.token_expires_at = None
            if current is None:
                current = GmailConnection(google_account_id=account_id, email=email)
                session.add(current)
            current.email = email
            current.status = "CONNECTED"
            current.access_token_encrypted = self.fernet.encrypt(access.encode()).decode()
            current.refresh_token_encrypted = refresh_encrypted
            current.token_expires_at = utc_database_now() + timedelta(seconds=expires)
            session.flush()
            result = GmailAccount(current.id, current.email, current.status)
        return result

    def current(self, *, connected_only: bool = True) -> GmailAccount | None:
        with self.factory() as session:
            statement = select(GmailConnection)
            if connected_only:
                statement = statement.where(GmailConnection.status == "CONNECTED")
            else:
                statement = statement.where(GmailConnection.status != "DISCONNECTED")
            account = session.scalar(statement.order_by(GmailConnection.id.desc()).limit(1))
            return GmailAccount(account.id, account.email, account.status) if account is not None else None

    def disconnect(self) -> bool:
        with self.factory.begin() as session:
            account = session.scalar(
                select(GmailConnection)
                .where(GmailConnection.status != "DISCONNECTED")
                .order_by(GmailConnection.id.desc())
                .limit(1)
                .with_for_update()
            )
            if account is None:
                return False
            account.status = "DISCONNECTED"
            account.access_token_encrypted = None
            account.refresh_token_encrypted = None
            account.token_expires_at = None
            return True

    def require_reauthorization(self, account_id: int) -> None:
        """Ask the user to reconnect, e.g. when a connection made before sending existed lacks that permission."""
        self._mark_reauthorization(account_id)

    def _mark_reauthorization(self, account_id: int) -> None:
        with self.factory.begin() as session:
            account = session.get(GmailConnection, account_id)
            if account is not None and account.status == "CONNECTED":
                account.status = "REAUTH_REQUIRED"

    def _access_token(self, account_id: int, *, force_refresh: bool = False) -> str:
        with self.factory() as session:
            account = session.get(GmailConnection, account_id)
            if account is None or account.status != "CONNECTED":
                raise GoogleGatewayError("gmail.disconnected", "Gmail is not connected. Reconnect to continue.")
            encrypted_refresh = account.refresh_token_encrypted
            encrypted_access = account.access_token_encrypted
            expiry = account.token_expires_at

        # Close the read transaction before any writes or network requests.
        if not encrypted_refresh:
            self._mark_reauthorization(account_id)
            raise GoogleGatewayError("gmail.reauthorization_required", "Gmail authorization is missing.")
        try:
            refresh_token = self.fernet.decrypt(encrypted_refresh.encode()).decode()
            if not force_refresh and expiry is not None and expiry > utc_database_now() + timedelta(seconds=60):
                if encrypted_access:
                    return self.fernet.decrypt(encrypted_access.encode()).decode()
        except (InvalidToken, ValueError) as exc:
            raise GoogleGatewayError("gmail.invalid_stored_token", "Gmail credentials cannot be decrypted.") from exc

        try:
            response = self._exchange(refresh_token=refresh_token)
        except GoogleGatewayError as exc:
            if exc.http_status in {400, 401, 403}:
                self._mark_reauthorization(account_id)
                raise GoogleGatewayError(
                    "gmail.reauthorization_required", "Reconnect Gmail to restore authorization."
                ) from exc
            raise
        new_access = response.get("access_token")
        expires = response.get("expires_in", 3600)
        if not isinstance(new_access, str) or not new_access or not isinstance(expires, int) or expires <= 0:
            raise GoogleGatewayError(
                "gmail.invalid_token", "Google returned invalid refreshed credentials.", retryable=True
            )
        with self.factory.begin() as session:
            account = session.get(GmailConnection, account_id, with_for_update=True)
            if account is None or account.status != "CONNECTED":
                raise GoogleGatewayError("gmail.disconnected", "Gmail was disconnected during token refresh.")
            account.access_token_encrypted = self.fernet.encrypt(new_access.encode()).decode()
            account.token_expires_at = utc_database_now() + timedelta(seconds=expires)
            new_refresh = response.get("refresh_token")
            if isinstance(new_refresh, str) and new_refresh:
                account.refresh_token_encrypted = self.fernet.encrypt(new_refresh.encode()).decode()
        return new_access

    def gmail_json(self, account_id: int, path: str, *, params: dict[str, str | int] | None = None) -> dict[str, Any]:
        # Callers must supply a relative, fixed API path, not an external URL.
        if not path.startswith("/") or ".." in path or "?" in path or "#" in path:
            raise ValueError("Invalid Gmail API path")
        access = self._access_token(account_id)
        try:
            return self.gateway.request("GET", GMAIL_URL + path, access_token=access, params=params)
        except GoogleGatewayError as exc:
            if exc.http_status != 401:
                raise
        access = self._access_token(account_id, force_refresh=True)
        try:
            return self.gateway.request("GET", GMAIL_URL + path, access_token=access, params=params)
        except GoogleGatewayError as exc:
            if exc.http_status == 401:
                self._mark_reauthorization(account_id)
            raise

    def gmail_send(self, account_id: int, raw_message: str, *, thread_id: str | None) -> dict[str, Any]:
        """Send a base64url-encoded RFC 822 message, as a reply in `thread_id` when given."""
        body: dict[str, Any] = {"raw": raw_message}
        if thread_id:
            body["threadId"] = thread_id
        access = self._access_token(account_id)
        try:
            return self.gateway.request("POST", GMAIL_URL + "/messages/send", access_token=access, json_body=body)
        except GoogleGatewayError as exc:
            if exc.http_status != 401:
                raise
        access = self._access_token(account_id, force_refresh=True)
        try:
            return self.gateway.request("POST", GMAIL_URL + "/messages/send", access_token=access, json_body=body)
        except GoogleGatewayError as exc:
            if exc.http_status == 401:
                self._mark_reauthorization(account_id)
            raise
