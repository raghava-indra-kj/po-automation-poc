"""Typed configuration with explicit mode-specific dotenv precedence."""

import os
from pathlib import Path
from typing import Literal

from pydantic import Field, HttpUrl, SecretStr, TypeAdapter, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

type AppEnvironment = Literal["development", "testing", "staging", "production"]
type LogLevel = Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"]


class Settings(BaseSettings):
    """Settings for application initialization; environment variables win over dotenv files."""

    model_config = SettingsConfigDict(env_prefix="APP_", extra="ignore", env_file_encoding="utf-8")

    name: str = "PO Automation"
    environment: AppEnvironment = "development"
    log_level: LogLevel = "INFO"
    cors_origins: list[str] = Field(default_factory=list)
    frontend_dist: Path | None = None
    database_url: SecretStr | None = None
    processing_enabled: bool = True
    processing_poll_seconds: float = Field(default=1.0, ge=0.1, le=60.0)
    processing_lease_seconds: int = Field(default=300, ge=15, le=3600)
    processing_max_attempts: int = Field(default=3, ge=1, le=100)
    document_storage_dir: Path = Path("storage/documents")
    document_max_upload_bytes: int = Field(default=20 * 1024 * 1024, ge=1, le=100 * 1024 * 1024)
    contact_enabled: bool = True
    contact_supplier_name: str = Field(default="Henkel India Pvt. Ltd.", min_length=1, max_length=255)
    contact_gateway_protected: bool = False
    contact_max_submissions_per_minute: int = Field(default=10, ge=1, le=100)
    contact_privacy_text: str = Field(
        default="I agree to the use of my contact details and purchase order to process this request.",
        min_length=1,
        max_length=1000,
    )

    # AI access is optional while bootstrapping the database; missing credentials
    # leave IDENTIFY/EXTRACT jobs queued, never fabricate classification results.
    ai_enabled: bool = True
    ai_base_url: str = "https://api.openai.com/v1"
    ai_api_key: SecretStr | None = None
    ai_model: str | None = Field(default=None, max_length=128)
    ai_json_mode: bool = True
    ai_timeout_seconds: float = Field(default=60.0, ge=5.0, le=300.0)
    ai_identification_max_chars: int = Field(default=30000, ge=100, le=250000)
    ai_extraction_max_chars: int = Field(default=100000, ge=100, le=250000)

    # Gmail integration stays disabled until all required OAuth settings are present.
    gmail_client_id: str | None = None
    gmail_client_secret: SecretStr | None = None
    gmail_redirect_uri: str = "http://127.0.0.1:8000/api/v1/gmail/callback"
    gmail_token_encryption_key: SecretStr | None = None
    gmail_sync_query: str = "newer_than:7d has:attachment"
    gmail_sync_page_size: int = Field(default=25, ge=1, le=100)
    gmail_sync_max_pages: int = Field(default=10, ge=1, le=100)

    @model_validator(mode="after")
    def validate_gmail_configuration(self) -> Settings:
        supplied = (
            bool(self.gmail_client_id),
            bool(self.gmail_client_secret and self.gmail_client_secret.get_secret_value()),
            bool(self.gmail_token_encryption_key and self.gmail_token_encryption_key.get_secret_value()),
        )
        if any(supplied) and not all(supplied):
            raise ValueError(
                "Gmail integration needs APP_GMAIL_CLIENT_ID, APP_GMAIL_CLIENT_SECRET and APP_GMAIL_TOKEN_ENCRYPTION_KEY."
            )
        if all(supplied):
            callback = TypeAdapter(HttpUrl).validate_python(self.gmail_redirect_uri)
            if (
                (callback.scheme != "https" and callback.host not in ("127.0.0.1", "localhost", "[::1]"))
                or callback.username
                or callback.password
            ):
                raise ValueError("Gmail OAuth callbacks require HTTPS, or HTTP on localhost for development.")
        return self

    @model_validator(mode="after")
    def validate_ai_configuration(self) -> Settings:
        if not self.ai_enabled:
            return self
        has_key = bool(self.ai_api_key and self.ai_api_key.get_secret_value().strip())
        has_model = bool(self.ai_model and self.ai_model.strip())
        if has_key != has_model:
            raise ValueError("APP_AI_API_KEY and APP_AI_MODEL must both be configured or both unset.")
        return self


def load_settings() -> Settings:
    """Load env/.env, mode and local overrides (in that order)."""
    environment = os.environ.get("APP_ENV", "development")
    if environment not in ("development", "testing", "staging", "production"):
        raise ValueError(f"Unsupported APP_ENV: {environment!r}")

    # Local development starts from the project root; deployed wheels can rely on
    # actual process environment variables without an env/ directory.
    env_dir = Path.cwd() / "env"
    env_files = (
        env_dir / ".env",
        env_dir / f".env.{environment}",
        env_dir / ".env.local",
        env_dir / f".env.{environment}.local",
    )

    return Settings(environment=environment, _env_file=env_files)
