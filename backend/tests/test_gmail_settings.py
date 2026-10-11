import pytest
from pydantic import ValidationError

from po_automation.config import Settings


@pytest.mark.parametrize(
    "callback",
    [
        "https://po-automation.vivekaa.space/api/v1/gmail/callback",
        "http://localhost:5003/api/v1/gmail/callback",
        "http://127.0.0.1:5003/api/v1/gmail/callback",
    ],
)
def test_gmail_accepts_deployed_https_and_local_callbacks(monkeypatch, callback):
    monkeypatch.delenv("APP_AI_API_KEY", raising=False)
    monkeypatch.delenv("APP_AI_MODEL", raising=False)
    settings = Settings(
        gmail_client_id="test-client",
        gmail_client_secret="test-secret",
        gmail_token_encryption_key="test-key",
        gmail_redirect_uri=callback,
        ai_enabled=False,
    )
    assert settings.gmail_redirect_uri == callback


@pytest.mark.parametrize(
    "callback",
    [
        "http://po-automation.vivekaa.space/api/v1/gmail/callback",
        "http://localhost.evil.example:5003/api/v1/gmail/callback",
        "/api/v1/gmail/callback",
        "https://user:password@example.com/callback",
    ],
)
def test_gmail_rejects_insecure_or_invalid_callbacks(callback):
    with pytest.raises(ValidationError):
        Settings(
            gmail_client_id="test-client",
            gmail_client_secret="test-secret",
            gmail_token_encryption_key="test-key",
            gmail_redirect_uri=callback,
            ai_enabled=False,
        )
