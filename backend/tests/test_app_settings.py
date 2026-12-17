"""Model choices are verified before being saved and shared by AI calls."""

from test_po_review_api import application as review_application

from po_automation.features.app_settings.service import ModelSettings, SelectedModelClient
from po_automation.features.processing.contracts import ProcessingFailure
from po_automation.infra.ai.client import AIJsonResponse

application = review_application


def test_model_settings_api_and_shared_selection(application):
    client, factory, app, _ = application
    calls = []

    class FakeClient:
        def __init__(self, model):
            self.model = model

        def generate_json(self, system, user):
            calls.append((self.model, system, user))
            if self.model == "gpt-6.1-sol":
                raise ProcessingFailure("ai.unavailable", "Unavailable", retryable=False)
            return AIJsonResponse({"ok": True}, "test", self.model)

    service = ModelSettings(factory, "gpt-6-luna", FakeClient)
    app.state.model_settings = service
    url = "/api/v1/settings/ai-model"
    response = client.get(url)
    assert response.status_code == 200
    assert response.json() == {
        "selected": "luna",
        "models": [{"key": "luna", "name": "Luna"}, {"key": "terra", "name": "Terra"}, {"key": "sol", "name": "Sol"}],
        "canTest": True,
    }
    assert client.post(url + "/test", json={"selected": "terra"}).status_code == 200
    assert service.current_choice() == "luna"
    assert client.put(url, json={"selected": "terra"}).status_code == 200
    assert ModelSettings(factory, "gpt-6-luna", FakeClient).current_choice() == "terra"
    assert SelectedModelClient(service).generate_json("system", "user").model == "gpt-6.1-terra"
    assert client.put(url, json={"selected": "sol"}).status_code == 502
    assert service.current_choice() == "terra"
    assert client.put(url, json={"selected": "unknown"}).status_code == 422
    assert calls[-1][0] == "gpt-6.1-sol"


def test_model_test_without_credentials_does_not_change_selection(application):
    client, factory, app, _ = application
    app.state.model_settings = ModelSettings(factory, "gpt-6-luna", None)
    url = "/api/v1/settings/ai-model"
    assert client.get(url).json()["canTest"] is False
    assert client.put(url, json={"selected": "terra"}).status_code == 503
    assert client.get(url).json()["selected"] == "luna"
