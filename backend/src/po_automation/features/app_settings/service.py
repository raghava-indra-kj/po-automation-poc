"""Model selection shared by all AI features."""

import logging
from collections.abc import Callable
from typing import Literal, cast

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from ...api.errors import ApiException
from ...infra.ai.client import AIJsonResponse, JsonAIClient
from ...infra.database.models.app_settings import AppSetting
from ..processing.contracts import ProcessingFailure

ModelChoice = Literal["luna", "terra", "sol"]
MODELS: dict[ModelChoice, tuple[str, str]] = {
    "luna": ("Luna", "gpt-6-luna"),
    "terra": ("Terra", "gpt-6.1-terra"),
    "sol": ("Sol", "gpt-6.1-sol"),
}
SETTING_KEY = "ai_model"
logger = logging.getLogger("po_automation.ai")


class ModelSettings:
    def __init__(
        self,
        factory: sessionmaker[Session],
        configured_model: str | None,
        client_factory: Callable[[str], JsonAIClient] | None,
    ) -> None:
        self.factory = factory
        self.initial_choice: ModelChoice = next(
            (key for key, (_, model_id) in MODELS.items() if model_id == configured_model), "luna"
        )
        self.client_factory = client_factory

    def current_choice(self) -> ModelChoice:
        with self.factory() as session:
            setting = session.get(AppSetting, SETTING_KEY)
            value = setting.value if setting is not None else self.initial_choice
        if value not in MODELS:
            raise ApiException(
                503, "AI model unavailable", "The selected AI model is not supported.", "settings.invalid_model"
            )
        return cast(ModelChoice, value)

    def test(self, choice: ModelChoice) -> None:
        if self.client_factory is None:
            raise ApiException(503, "AI unavailable", "AI is not configured.", "settings.ai_unavailable")
        try:
            response = self.client_factory(MODELS[choice][1]).generate_json(
                'Return only the JSON object {"ok":true}.', "Check the connection."
            )
            if response.data != {"ok": True}:
                raise ValueError("Unexpected response")
        except ProcessingFailure, ValueError:
            raise ApiException(
                502,
                "Model check failed",
                "Could not verify this model. Check its availability and try again.",
                "settings.model_check_failed",
            ) from None

    def save(self, choice: ModelChoice) -> None:
        self.test(choice)
        try:
            with self.factory.begin() as session:
                setting = session.get(AppSetting, SETTING_KEY, with_for_update=True)
                if setting is None:
                    session.add(AppSetting(key=SETTING_KEY, value=choice))
                else:
                    setting.value = choice
        except IntegrityError:
            # Another process initialized the singleton while the model was being checked.
            with self.factory.begin() as session:
                setting = session.get(AppSetting, SETTING_KEY, with_for_update=True)
                if setting is None:
                    raise
                setting.value = choice


class SelectedModelClient:
    """Resolve the selected model once for each request to the AI provider."""

    def __init__(self, settings: ModelSettings) -> None:
        self.settings = settings

    def generate_json(self, system: str, user: str) -> AIJsonResponse:
        choice = self.settings.current_choice()
        factory = self.settings.client_factory
        if factory is None:
            raise ProcessingFailure("ai.unavailable", "AI is not configured.", retryable=False)
        model = MODELS[choice][1]
        logger.info("Starting AI request with model %s", model)
        return factory(model).generate_json(system, user)
