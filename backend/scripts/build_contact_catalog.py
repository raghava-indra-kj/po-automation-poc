"""Extract public dropdown choices from a supplied Henkel HTML snapshot, without executing it."""

import hashlib
import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

FIELDS = {
    "organization.department": ("department", "Department", None),
    "organization.jobTitle": ("jobTitle", "Job Title", "department"),
    "organization.employees": ("organisationSize", "Organisation Size", None),
    "organization.industry": ("industry", "Industry", None),
    "organization.marketSegment": ("marketSegment", "Market Segment", "industry"),
    "product.category": ("productCategory", "Product Category", None),
    "product.name": ("product", "Product", "productCategory"),
}


class ChoicesParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.groups = {}
        self.current = None

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        component = attrs.get("data-components")
        if component in {"FormOptions", "DependantFormOptions"}:
            config = json.loads(attrs.get("data-components-params-" + component.lower(), "{}"))
            self.current = self.groups.setdefault(config["name"], []) if config.get("name") in FIELDS else None
        if self.current is not None and "data-value" in attrs and "formoptions__option" in attrs.get("class", ""):
            self.current.append((attrs["data-value"], attrs.get("data-parentvalue")))


def choice_id(key, value):
    digest = hashlib.sha256(f"{key}:{value}".encode()).hexdigest()[:12]
    return digest


def build(source):
    parser = ChoicesParser()
    parser.feed(source)
    groups = []
    for name, (key, label, parent_key) in FIELDS.items():
        options = []
        for value, parent in parser.groups[name]:
            options.append(
                {
                    "value": choice_id(key, f"{parent}:{value}" if parent else value),
                    "label": re.sub(r"\s+", " ", value.replace("\ufffd", "")).strip(),
                    "parentValue": choice_id(parent_key, parent) if parent else None,
                }
            )
        groups.append({"key": key, "label": label, "parentKey": parent_key, "options": options})
    return {"version": "2026-10-14.v1", "groups": groups}


if __name__ == "__main__":
    content = build(Path(sys.argv[1]).read_text(encoding="utf-8-sig"))
    Path(sys.argv[2]).write_text(json.dumps(content, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
