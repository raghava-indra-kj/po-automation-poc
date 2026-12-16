"""Stable, readable public references independent of internal database identifiers."""

from secrets import choice

REQUEST_REFERENCE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
REQUEST_REFERENCE_PATTERN = r"REQ-[2-9A-HJ-NP-Z]{12}"


def generate_request_reference() -> str:
    return "REQ-" + "".join(choice(REQUEST_REFERENCE_ALPHABET) for _ in range(12))
