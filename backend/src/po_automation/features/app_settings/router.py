"""Read and update the selected AI model."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response

from ...api.errors import ApiException
from ...api.schema import ApiSchema
from .service import MODELS, ModelChoice, ModelSettings

router = APIRouter(prefix="/settings", tags=["settings"])


class ModelOption(ApiSchema):
    key: ModelChoice
    name: str


class ModelSettingsView(ApiSchema):
    selected: ModelChoice
    models: list[ModelOption]
    can_test: bool


class ModelSelection(ApiSchema):
    selected: ModelChoice


def get_settings(request: Request) -> ModelSettings:
    service: ModelSettings | None = getattr(request.app.state, "model_settings", None)
    if service is None:
        raise ApiException(503, "Unavailable", "Application settings are unavailable.", "settings.unavailable")
    return service


@router.get("/ai-model", response_model=ModelSettingsView)
def read_model(response: Response, service: Annotated[ModelSettings, Depends(get_settings)]) -> ModelSettingsView:
    response.headers["Cache-Control"] = "no-store"
    return ModelSettingsView.model_validate(
        {
            "selected": service.current_choice(),
            "models": [{"key": key, "name": name} for key, (name, _) in MODELS.items()],
            "can_test": service.client_factory is not None,
        },
        by_name=True,
    )


@router.post("/ai-model/test")
def test_model(
    selection: ModelSelection, response: Response, service: Annotated[ModelSettings, Depends(get_settings)]
) -> dict[str, bool]:
    service.test(selection.selected)
    response.headers["Cache-Control"] = "no-store"
    return {"ok": True}


@router.put("/ai-model", response_model=ModelSettingsView)
def save_model(
    selection: ModelSelection, response: Response, service: Annotated[ModelSettings, Depends(get_settings)]
) -> ModelSettingsView:
    service.save(selection.selected)
    return read_model(response, service)
