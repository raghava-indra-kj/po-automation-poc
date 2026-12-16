"""Application identity shared with the frontend build."""

import json
from importlib.resources import files

APP_NAME: str = json.loads(files("po_automation").joinpath("branding.json").read_text(encoding="utf-8"))["name"]
