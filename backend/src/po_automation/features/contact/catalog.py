"""Versioned, public reference choices. No customer records or third-party API credentials."""

import json
from functools import lru_cache
from importlib.resources import files


@lru_cache
def contact_catalog() -> dict:
    return json.loads(files(__package__).joinpath("catalog.json").read_text(encoding="utf-8"))


def validate_choices(values: dict) -> None:
    for group in contact_catalog()["groups"]:
        selected = values.get(group["key"])
        if not selected:
            continue
        option = next((item for item in group["options"] if item["value"] == selected), None)
        if option is None or (group["parentKey"] and option["parentValue"] != values.get(group["parentKey"])):
            raise ValueError(f"Choose a valid {group['label']}.")


def choice_label(key: str, selected: str | None) -> str | None:
    group = next((group for group in contact_catalog()["groups"] if group["key"] == key), None)
    return next((item["label"] for item in group["options"] if item["value"] == selected), None) if group else None
