"""Provider transport contracts and safe treatment of failed AI calls."""

import json

import httpx
import pytest

from po_automation.features.processing.contracts import ProcessingFailure
from po_automation.infra.ai.client import OpenAICompatibleJsonClient


def provider(handler, *, json_mode=True):
    http = httpx.Client(transport=httpx.MockTransport(handler))
    return OpenAICompatibleJsonClient(
        base_url="https://ai.example/v1",
        api_key="secret-private-token",
        model="model-test",
        http_client=http,
        json_mode=json_mode,
    )


def test_json_provider_request_and_response() -> None:
    def handler(request):
        assert request.method == "POST"
        assert str(request.url) == "https://ai.example/v1/chat/completions"
        assert request.headers["Authorization"] == "Bearer secret-private-token"
        sent = json.loads(request.content)
        assert sent["messages"] == [
            {"role": "system", "content": "System"},
            {"role": "user", "content": "Document"},
        ]
        assert sent["response_format"] == {"type": "json_object"}
        return httpx.Response(
            200,
            headers={"X-Request-ID": "response-123"},
            json={
                "choices": [{"message": {"content": '{"classification":"PO"}'}}],
            },
        )

    response = provider(handler).generate_json("System", "Document")
    assert response.data == {"classification": "PO"}
    assert response.request_id == "response-123"
    assert response.provider == "openai-compatible"
    assert response.model == "model-test"
    assert response.raw_content == '{"classification":"PO"}'


def test_json_mode_can_be_disabled_for_compatible_providers() -> None:
    def handler(request):
        assert "response_format" not in json.loads(request.content)
        return httpx.Response(200, json={"choices": [{"message": {"content": "{}"}}]})

    assert provider(handler, json_mode=False).generate_json("", "").data == {}


@pytest.mark.parametrize(
    ("status", "retryable"),
    [(400, False), (401, False), (403, False), (404, False), (408, True), (429, True), (500, True), (503, True)],
)
def test_http_failures_do_not_leak_remote_error_bodies(status: int, retryable: bool) -> None:
    def handler(_request):
        return httpx.Response(status, text="PRIVATE CUSTOMER DATA AND API KEY", headers={"x-request-id": "req-a"})

    with pytest.raises(ProcessingFailure) as caught:
        provider(handler).generate_json("system", "secret document")
    assert caught.value.code == "ai.http_error"
    assert caught.value.retryable is retryable
    assert caught.value.http_status == status
    assert caught.value.provider_request_id == "req-a"
    assert "PRIVATE" not in str(caught.value)


def test_timeout_is_retryable_and_does_not_log_document() -> None:
    def handler(_request):
        raise httpx.ReadTimeout("secret embedded query")

    with pytest.raises(ProcessingFailure) as caught:
        provider(handler).generate_json("system", "secret document")
    assert caught.value.code == "ai.timeout"
    assert caught.value.retryable is True
    assert "secret" not in str(caught.value)


@pytest.mark.parametrize(
    ("envelope", "error"),
    [
        ({"choices": []}, "ai.invalid_response"),
        ({"choices": [{"message": {"content": None}}]}, "ai.invalid_response"),
        ({"choices": [{"message": {"content": "not json"}}]}, "ai.invalid_json"),
        ({"choices": [{"message": {"content": "[]"}}]}, "ai.invalid_schema"),
    ],
)
def test_invalid_responses_are_not_treated_as_success(envelope, error) -> None:
    with pytest.raises(ProcessingFailure) as caught:
        provider(lambda _: httpx.Response(200, json=envelope)).generate_json("", "")
    assert caught.value.code == error
    assert caught.value.retryable is True
    if error in ("ai.invalid_json", "ai.invalid_schema"):
        assert caught.value.raw_ai_response == envelope["choices"][0]["message"]["content"]


def test_reject_oversized_ai_response() -> None:
    huge = '{"document":"' + ("x" * 350_001) + '"}'
    with pytest.raises(ProcessingFailure) as caught:
        provider(
            lambda _: httpx.Response(
                200,
                json={
                    "choices": [{"message": {"content": huge}}],
                },
            )
        ).generate_json("", "")
    assert caught.value.code == "ai.response_too_large"
    assert caught.value.retryable is False
    assert caught.value.raw_ai_response == huge


def test_provider_requires_credentials_and_valid_base_url() -> None:
    with pytest.raises(ValueError):
        OpenAICompatibleJsonClient(base_url="localhost:3000", api_key="secret", model="test")
    with pytest.raises(ValueError):
        OpenAICompatibleJsonClient(base_url="https://ai.example/v1", api_key="", model="test")
