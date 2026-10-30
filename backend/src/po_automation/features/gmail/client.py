"""Minimal HTTP gateway for Google OAuth and the Gmail REST endpoints the app uses (read and send)."""

from typing import Any

import httpx

AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
USER_INFO_URL = "https://openidconnect.googleapis.com/v1/userinfo"
GMAIL_URL = "https://gmail.googleapis.com/gmail/v1/users/me"
GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly"
# Replies to customers are sent from the connected account, in the original thread.
GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send"
OAUTH_SCOPES = ("openid", "email", GMAIL_SCOPE, GMAIL_SEND_SCOPE)


class GoogleGatewayError(Exception):
    """Safe provider failure. Never persist raw HTTP responses or OAuth tokens."""

    def __init__(self, code: str, message: str, *, retryable: bool = False, http_status: int | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.retryable = retryable
        self.http_status = http_status


class GoogleGateway:
    def __init__(self, client: httpx.Client | None = None) -> None:
        self.client = client or httpx.Client(timeout=httpx.Timeout(30.0, connect=10.0), follow_redirects=False)
        self._owns_client = client is None

    def close(self) -> None:
        if self._owns_client:
            self.client.close()

    def request(
        self,
        method: str,
        url: str,
        *,
        access_token: str | None = None,
        form: dict[str, str] | None = None,
        params: dict[str, str | int] | None = None,
        json_body: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        headers = {"Accept": "application/json"}
        if access_token:
            headers["Authorization"] = f"Bearer {access_token}"
        try:
            response = self.client.request(method, url, headers=headers, data=form, params=params, json=json_body)
        except (httpx.TimeoutException, httpx.TransportError) as exc:
            raise GoogleGatewayError(
                "gmail.network_error", "Google service is temporarily unreachable.", retryable=True
            ) from exc
        if response.status_code >= 400:
            status = response.status_code
            reasons: set[str] = set()
            if status == 403:
                try:
                    error = response.json().get("error", {})
                    if isinstance(error, dict):
                        if isinstance(error.get("status"), str):
                            reasons.add(error["status"])
                        for entry in error.get("errors", []):
                            if isinstance(entry, dict) and isinstance(entry.get("reason"), str):
                                reasons.add(entry["reason"])
                except ValueError, AttributeError, TypeError:
                    pass
            limit_exceeded = bool(
                reasons.intersection(
                    {
                        "RESOURCE_EXHAUSTED",
                        "rateLimitExceeded",
                        "userRateLimitExceeded",
                        "quotaExceeded",
                    }
                )
            )
            insufficient_scope = bool(
                reasons.intersection({"insufficientPermissions", "ACCESS_TOKEN_SCOPE_INSUFFICIENT"})
            )
            if status == 401:
                code, message = "gmail.unauthorized", "Gmail authorization has expired or was rejected."
            elif status == 403 and insufficient_scope:
                code, message = "gmail.insufficient_scope", "Gmail permission is missing. Reconnect Gmail to grant it."
            elif status == 403 and limit_exceeded:
                code, message = "gmail.rate_limited", "Google rate limit exceeded."
            elif status == 403:
                code, message = "gmail.forbidden", "Gmail access was denied or is not enabled."
            elif status == 429:
                code, message = "gmail.rate_limited", "Google rate limit exceeded."
            elif status >= 500:
                code, message = "gmail.provider_unavailable", "Google service is temporarily unavailable."
            else:
                code, message = "gmail.provider_rejected", "Google rejected the operation."
            raise GoogleGatewayError(
                code, message, retryable=status == 429 or status >= 500 or limit_exceeded, http_status=status
            )
        try:
            data = response.json()
        except ValueError as exc:
            raise GoogleGatewayError("gmail.invalid_response", "Google returned invalid JSON.", retryable=True) from exc
        if not isinstance(data, dict):
            raise GoogleGatewayError(
                "gmail.invalid_response", "Google returned an unexpected response.", retryable=True
            )
        return data
