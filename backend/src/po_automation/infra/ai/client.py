"""Small OpenAI-compatible JSON chat adapter; business logic never imports an AI SDK.

Only caller-controlled model configuration is transmitted. Prompts, document text,
credentials and remote failure bodies are not logged.
"""

import json
from dataclasses import dataclass
from typing import Any, Protocol

import httpx

from ...features.processing.contracts import ProcessingFailure


@dataclass(frozen=True, slots=True)
class AIJsonResponse:
    data: object
    provider: str
    model: str
    request_id: str | None = None
    raw_content: str | None = None


class JsonAIClient(Protocol):
    """Small port allowing providers/fakes to be swapped without domain changes."""

    def generate_json(self, system: str, user: str) -> AIJsonResponse: ...


class OpenAICompatibleJsonClient:
    """Synchronous /chat/completions JSON client for a processing worker thread."""

    def __init__(
        self,
        *,
        base_url: str,
        api_key: str,
        model: str,
        timeout_seconds: float = 60.0,
        json_mode: bool = True,
        provider_name: str = "openai-compatible",
        http_client: httpx.Client | None = None,
    ) -> None:
        base_url = base_url.rstrip("/")
        if not base_url.startswith(("https://", "http://")):
            raise ValueError("AI base URL must be HTTP or HTTPS.")
        if not api_key.strip() or not model.strip():
            raise ValueError("AI API key and model are required.")
        self.url = f"{base_url}/chat/completions"
        self.model = model.strip()
        self.api_key = api_key
        self.json_mode = json_mode
        self.provider_name = provider_name
        self.timeout_seconds = timeout_seconds
        self.http_client = http_client

    def generate_json(self, system: str, user: str) -> AIJsonResponse:
        body: dict[str, Any] = {
            "model": self.model,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        }
        if self.json_mode:
            body["response_format"] = {"type": "json_object"}
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }
        try:
            if self.http_client is not None:
                response = self.http_client.post(self.url, headers=headers, json=body, timeout=self.timeout_seconds)
            else:
                with httpx.Client(timeout=self.timeout_seconds, follow_redirects=False) as client:
                    response = client.post(self.url, headers=headers, json=body)
        except httpx.TimeoutException as exc:
            raise self._failure("ai.timeout", "The AI provider timed out.", retryable=True) from exc
        except httpx.RequestError as exc:
            raise self._failure(
                "ai.connection_failed", "The AI provider could not be reached.", retryable=True
            ) from exc

        request_id = response.headers.get("x-request-id")
        if request_id is not None:
            request_id = request_id.strip()[:255] or None
        if response.status_code >= 400:
            status = response.status_code
            retryable = status in (408, 409, 425, 429) or status >= 500
            raise self._failure(
                "ai.http_error",
                "The AI provider rejected the request or is unavailable.",
                retryable=retryable,
                http_status=status,
                request_id=request_id,
            )
        try:
            envelope = response.json()
            if not isinstance(envelope, dict):
                raise ValueError("Invalid response envelope")
            choices = envelope["choices"]
            if not isinstance(choices, list) or not choices:
                raise ValueError("Response has no choices")
            message = choices[0]["message"]
            content = message["content"]
            if not isinstance(content, str) or not content.strip():
                raise ValueError("Response has no text")
        except (ValueError, TypeError, KeyError, IndexError) as exc:
            raise self._failure(
                "ai.invalid_response",
                "AI provider returned an invalid response envelope.",
                retryable=True,
                request_id=request_id,
                raw_ai_response=response.text,
            ) from exc
        # Limit the amount of untrusted JSON a provider can make the worker parse.
        if len(content) > 350_000:
            raise self._failure(
                "ai.response_too_large",
                "The AI response exceeded the supported size.",
                retryable=False,
                request_id=request_id,
                raw_ai_response=content,
            )
        try:
            data = json.loads(content)
        except (ValueError, TypeError) as exc:
            raise self._failure(
                "ai.invalid_json",
                "AI provider returned invalid JSON.",
                retryable=True,
                request_id=request_id,
                raw_ai_response=content,
            ) from exc
        if not isinstance(data, dict):
            raise self._failure(
                "ai.invalid_schema",
                "AI provider returned an unexpected JSON structure.",
                retryable=True,
                request_id=request_id,
                raw_ai_response=content,
            )
        return AIJsonResponse(data, self.provider_name, self.model, request_id, content)

    def _failure(
        self,
        code: str,
        message: str,
        *,
        retryable: bool,
        http_status: int | None = None,
        request_id: str | None = None,
        raw_ai_response: str | None = None,
    ) -> ProcessingFailure:
        return ProcessingFailure(
            code,
            message,
            retryable=retryable,
            http_status=http_status,
            provider=self.provider_name,
            model=self.model,
            provider_request_id=request_id,
            raw_ai_response=raw_ai_response,
        )
