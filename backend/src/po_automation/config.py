"""Typed configuration with explicit mode-specific dotenv precedence."""

import os
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr, model_validator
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
    product_image_dir: Path = Path(__file__).resolve().parents[2] / "data/product-images"
    product_image_presets_dir: Path = Path(__file__).resolve().parents[3] / "assets/products"
    document_max_upload_bytes: int = Field(default=20 * 1024 * 1024, ge=1, le=100 * 1024 * 1024)
    # Reset Demo Data has no login behind it; turn this off to accept resets only from the computer the backend runs on.
    demo_reset_allow_remote: bool = True
    contact_enabled: bool = True
    contact_gateway_protected: bool = False
    contact_max_submissions_per_minute: int = Field(default=10, ge=1, le=100)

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

    # The mailbox purchase orders arrive at and customer emails are sent from (IMAP to read, SMTP to send).
    # Email stays off until the address, password and both servers are set; the password lives only in .env.
    mail_address: str | None = Field(default=None, max_length=320)
    mail_username: str | None = Field(default=None, max_length=320)
    mail_password: SecretStr | None = None
    mail_imap_host: str | None = None
    mail_imap_port: int = Field(default=993, ge=1, le=65535)
    mail_smtp_host: str | None = None
    mail_smtp_port: int = Field(default=465, ge=1, le=65535)
    mail_folder: str = "INBOX"
    # Where copies of sent emails are saved; left empty, the server's own Sent folder is found automatically.
    mail_sent_folder: str | None = None
    mail_from_name: str = "Henkel Order Desk"
    mail_sync_days: int = Field(default=7, ge=1, le=365)
    mail_timeout_seconds: float = Field(default=30.0, ge=5.0, le=300.0)

    def mail_missing_settings(self) -> list[str]:
        """The APP_MAIL_* settings that still need a value before email can be used."""
        missing = []
        if not (self.mail_address or "").strip():
            missing.append("APP_MAIL_ADDRESS")
        if not (self.mail_password and self.mail_password.get_secret_value()):
            missing.append("APP_MAIL_PASSWORD")
        if not (self.mail_imap_host or "").strip():
            missing.append("APP_MAIL_IMAP_HOST")
        if not (self.mail_smtp_host or "").strip():
            missing.append("APP_MAIL_SMTP_HOST")
        return missing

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
