"""Check explicit delivery requirements from the accepted PO's source text.

The AI interprets general prose. These checks independently enforce supported
date, shipment count, quantity, and receiving constraints without changing the
order or guessing at unknown units or a requested split.
"""

import re
from collections import defaultdict
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from typing import Literal

from .suggestion_contracts import AIReadySuggestion, SuggestionContext, SuggestionLine

_MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split()
_DATE = re.compile(
    r"\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}(?:st|nd|rd|th)?\s+"
    r"(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|"
    r"sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s*,?\s+\d{4})\b",
    re.IGNORECASE,
)
_CLAUSE = re.compile(r"(?<=[.!?;])\s+|[\r\n]+")
_DEADLINE = re.compile(r"\b(?:by|before|no later than|on or before)\s*$", re.IGNORECASE)
_EARLIEST = re.compile(
    r"\b(?:no earlier than|not before|(?:do not|never)\s+(?:ship|deliver|arrive)\s+before)\s*$", re.IGNORECASE
)
_RANGE_START = re.compile(r"\b(?:between|from)\s*$", re.IGNORECASE)
_SCHEDULE = re.compile(r"\b(?:deliver\w*|ship(?:ment\w*|ped|ping)?|arriv\w*|receiv\w*|balance)\b", re.IGNORECASE)
_SINGLE = re.compile(
    r"\b(?:do not split|no (?:split|partial) (?:deliveries|shipments)|"
    r"partial (?:deliveries|shipments) (?:are )?(?:not (?:accepted|allowed|permitted)|prohibited)|"
    r"in (?:a single|one) (?:delivery|shipment)|(?:single|one) (?:delivery|shipment) (?:only|required)|"
    r"(?:both|all) (?:lines|items) (?:must arrive|must be delivered) together|"
    r"(?:deliver|ship) (?:the complete order|both lines|all lines|everything) together)\b",
    re.IGNORECASE,
)
_FULL_PACKS = re.compile(
    r"\b(?:only (?:accepts?|in) (?:unopened )?full (?:cartons|cases|packs)|"
    r"(?:unopened )?full (?:cartons|cases|packs) only|"
    r"must be (?:delivered )?in (?:unopened )?full (?:cartons|cases|packs))\b",
    re.IGNORECASE,
)
_CLARIFY = re.compile(
    r"\b(?:confirm|agree|clarify)\b[^.!?;]{0,150}\b(?:split|quantit(?:y|ies)|dates?)\b"
    r"[^.!?;]{0,80}\b(?:with|before)\b|"
    r"\b(?:call|contact)\b[^.!?;]{0,80}\b(?:confirm|agree|clarify)\b"
    r"[^.!?;]{0,80}\b(?:split|quantit(?:y|ies)|dates?)\b",
    re.IGNORECASE,
)
_TIME = r"(?:[01]\d|2[0-3]):[0-5]\d"
_WINDOW = re.compile(rf"\b({_TIME})\s*(?:and|to|[-–—])\s*({_TIME})\b", re.IGNORECASE)
_WEEKDAYS = re.compile(r"\b(?:weekdays(?: only)?|monday (?:to|through) friday)\b", re.IGNORECASE)
_COUNT_WORDS = "one two three four five six seven eight nine ten".split()
_COUNTS: dict[str, int] = {word: number for number, word in enumerate(_COUNT_WORDS, 1)}
_COUNT = rf"(?:\d{{1,12}}(?:,\d{{3}})*(?:\.\d{{1,3}})?|{'|'.join(_COUNT_WORDS)}|first|second|third)"
_SHIPMENT_COUNT = re.compile(
    r"\b(?:arrange|schedule|split into|ship in|deliver in) (\d{1,3}|two|three|four|five)"
    r" (?:separate )?(?:deliveries|shipments)\b",
    re.IGNORECASE,
)
_CAP = re.compile(
    rf"\b(?:at most|no more than|up to|(?:a )?maximum of)\s+(?P<quantity>{_COUNT})\s+"
    r"(?P<unit>[a-z]+)\s+(?:per|in each|in any)\s+(?:delivery|shipment|drop)\b",
    re.IGNORECASE,
)
_QUANTITY = re.compile(
    r"(?:\b(?:deliver|ship|and)\b|,)\s+(?:(?:all|the|remaining|final|a|further|another)\s+)*"
    rf"(?P<quantity>{_COUNT})\s+(?:(?:unopened|full)\s+)*(?P<unit>[a-z]+)\b"
    r"(?:\s+(?:of|for|from)\s+line\s+(?P<line>\d{1,4})\b)?"
    r"(?!\s+(?:(?:in|for)\s+each|per|to\s+a\s+(?:case|carton|pack))\b)",
    re.IGNORECASE,
)
_FULL_LINE = re.compile(r"\bline\s+(\d{1,4})\s+in full\b", re.IGNORECASE)
_PRIORITY = re.compile(r"\bprioriti[sz](?:e|ing)\s+line\s+(\d{1,4})\b", re.IGNORECASE)
_FILL = re.compile(r"\b(?:as much as possible|maximum possible)\b", re.IGNORECASE)
_UNIT_ALIASES = {
    "case": "cs",
    "cases": "cs",
    "each": "ea",
    "bags": "bag",
    "kilogram": "kg",
    "kilograms": "kg",
    "kgs": "kg",
    "litre": "l",
    "litres": "l",
    "liter": "l",
    "liters": "l",
}
_SHIPPING_UNITS = {
    "cs",
    "ea",
    "bag",
    "bottle",
    "can",
    "carton",
    "cartridge",
    "kg",
    "l",
    "pack",
    "piece",
    "tube",
    "unit",
}


def _unit(value: str | None) -> str:
    cleaned = (value or "").lower().strip()
    return _UNIT_ALIASES.get(cleaned, cleaned.removesuffix("s")) if len(cleaned) > 2 else cleaned


def _number(value: str) -> Decimal:
    word = value.lower()
    if word in _COUNTS:
        return Decimal(_COUNTS[word])
    if word in {"first", "second", "third"}:
        return Decimal(1)
    return Decimal(word.replace(",", ""))


@dataclass(frozen=True)
class _DatedClause:
    day: date
    text: str
    kind: Literal["exact", "deadline", "earliest"] = "exact"


def _calendar_date(value: str) -> date:
    if "-" in value:
        return date.fromisoformat(value)
    parts = re.findall(r"\d+|[a-z]+", value.lower())
    return date(int(parts[-1]), _MONTHS.index(parts[-2][:3]) + 1, int(parts[0]))


def _dated_clauses(text: str, *, include_windows: bool = False) -> Iterator[_DatedClause]:
    for sentence in _CLAUSE.split(text.strip()):
        if not _SCHEDULE.search(sentence) and not (include_windows and _WINDOW.search(sentence)):
            continue
        dates = list(_DATE.finditer(sentence))
        if not dates:
            continue
        if (
            len(dates) == 2
            and _RANGE_START.search(sentence[: dates[0].start()])
            and sentence[dates[0].end() : dates[1].start()].strip().lower() in {"and", "to", "through", "-", "–", "—"}
        ):
            yield _DatedClause(_calendar_date(dates[0][0]), sentence, "earliest")
            yield _DatedClause(_calendar_date(dates[1][0]), sentence, "deadline")
            continue
        starts_with_date = sentence[: dates[0].start()].strip().lower() in {"", "on"}
        for index, match in enumerate(dates):
            previous_end = dates[index - 1].end() if index else 0
            next_start = dates[index + 1].start() if index + 1 < len(dates) else len(sentence)
            before = sentence[previous_end : match.start()]
            if len(dates) == 1:
                phrase = sentence
            elif starts_with_date:
                phrase = sentence[match.end() : next_start]
            else:
                phrase = before
            day = _calendar_date(match[0])
            if _EARLIEST.search(before):
                yield _DatedClause(day, phrase, "earliest")
            elif deadline := _DEADLINE.search(before):
                if deadline[0].strip().lower() == "before":
                    day -= timedelta(days=1)
                yield _DatedClause(day, phrase, "deadline")
            else:
                yield _DatedClause(day, phrase)


def _unit_factor(line: SuggestionLine, unit: str) -> Decimal | None:
    if unit == _unit(line.standard_unit):
        return Decimal(1)
    if line.conversion and unit == _unit(line.conversion.alternate_unit):
        return line.conversion.factor
    return None


def _exact_allocations(clause: _DatedClause, lines: list[SuggestionLine], issues: list[str]) -> dict[int, Decimal]:
    required: dict[int, Decimal] = defaultdict(Decimal)
    by_line = {line.line_number: line for line in lines}
    for match in _QUANTITY.finditer(clause.text):
        unit = _unit(match["unit"])
        line_number = match["line"]
        candidates = [by_line[int(line_number)]] if line_number and int(line_number) in by_line else lines
        compatible = [(line, factor) for line in candidates if (factor := _unit_factor(line, unit)) is not None]
        if line_number and int(line_number) not in by_line:
            issues.append(f"The PO refers to line {line_number}, which is missing from the accepted order.")
        elif len(compatible) == 1:
            line, factor = compatible[0]
            required[line.purchase_order_item_id] += _number(match["quantity"]) * factor
        elif line_number or unit in _SHIPPING_UNITS:
            issues.append(f"Clarify the PO quantity in {match['unit']} for {clause.day.isoformat()}.")
    for number in _FULL_LINE.findall(clause.text):
        line = by_line.get(int(number))
        if line is None:
            issues.append(f"The PO refers to line {number}, which is missing from the accepted order.")
        else:
            required[line.purchase_order_item_id] = line.quantity
    return required


def _receiving_limits(text: str, lines: list[SuggestionLine], issues: list[str]) -> dict[str, Decimal]:
    limits: dict[str, Decimal] = {}
    for match in _CAP.finditer(text):
        unit = _unit(match["unit"])
        quantity = _number(match["quantity"])
        if quantity <= 0 or all(_unit_factor(line, unit) is None for line in lines):
            issues.append(f"Clarify the receiving limit stated in {match['unit']}.")
        else:
            limits[unit] = min(limits.get(unit, quantity), quantity)
    return limits


def _check_priority(
    clause: _DatedClause,
    lines: list[SuggestionLine],
    limits: dict[str, Decimal],
    planned: dict[date, dict[int, Decimal]],
) -> str | None:
    priority = _PRIORITY.search(clause.text)
    if not priority or not _FILL.search(clause.text):
        return None
    line = next((line for line in lines if line.line_number == int(priority[1])), None)
    if line is None:
        return f"The PO prioritises line {priority[1]}, which is missing from the accepted order."
    standard_unit = _unit(line.standard_unit)
    limit = limits.get(standard_unit)
    if limit is None or not line.shipper_size:
        return None
    actual = planned.get(clause.day, {})
    allocated_earlier = sum(
        quantities.get(line.purchase_order_item_id, Decimal(0))
        for day, quantities in planned.items()
        if day < clause.day
    )
    pack = line.shipper_size
    expected = min((line.quantity - allocated_earlier) // pack, limit // pack) * pack
    if actual.get(line.purchase_order_item_id, Decimal(0)) < expected:
        return f"Prioritise line {line.line_number} on {clause.day.isoformat()} within the PO receiving limit."
    # For the bounded single-unit cap, another full pack fitting in the
    # unused space is enough to prove that the first shipment is underfilled.
    cap_lines = [line for line in lines if _unit(line.standard_unit) == standard_unit]
    residual = limit - sum(actual.get(line.purchase_order_item_id, Decimal(0)) for line in cap_lines)
    for cap_line in cap_lines:
        earlier_or_current = sum(
            quantities.get(cap_line.purchase_order_item_id, Decimal(0))
            for day, quantities in planned.items()
            if day <= clause.day
        )
        if cap_line.shipper_size and cap_line.shipper_size <= min(residual, cap_line.quantity - earlier_or_current):
            return f"Fill the {clause.day.isoformat()} shipment up to the PO receiving limit using full packs."
    return None


def _full_packs_required(line: SuggestionLine, instructions_require_full_packs: bool) -> bool:
    """A line the reviewer approved for partial cartons is not held to the PO's full-carton wording."""
    if line.packing_policy == "PARTIAL_ALLOWED":
        return False
    return instructions_require_full_packs or line.packing_policy == "FULL_SHIPPERS"


def customer_constraint_issues(
    context: SuggestionContext, proposal: AIReadySuggestion, *, only_incompatible_packing: bool = False
) -> list[str]:
    """Return supported PO conflicts as actionable clarification issues."""
    text = context.delivery_instructions or ""
    issues: list[str] = []
    if _CLARIFY.search(text):
        issues.append("Confirm the delivery dates and quantities requested by the customer before planning.")
    if _SINGLE.search(text) and len(proposal.deliveries) != 1:
        issues.append("The PO requires all items to arrive in one shipment.")
    for count in _SHIPMENT_COUNT.findall(text):
        if _number(count) != len(proposal.deliveries):
            issues.append(f"The PO requests {count.lower()} shipments. Confirm the shipment schedule.")

    try:
        clauses = list(_dated_clauses(text, include_windows=True))
    except ValueError, OverflowError:
        return [] if only_incompatible_packing else ["Confirm the delivery date written on the PO."]
    exact_dates = {clause.day for clause in clauses if clause.kind == "exact"}
    deadlines = [clause.day for clause in clauses if clause.kind == "deadline"]
    earliest = [clause.day for clause in clauses if clause.kind == "earliest"]
    if context.requested_delivery_date is not None:
        deadlines.append(context.requested_delivery_date)
    planned: dict[date, dict[int, Decimal]] = defaultdict(lambda: defaultdict(Decimal))
    lines_by_id = {line.purchase_order_item_id: line for line in context.lines}
    limits = _receiving_limits(text, context.lines, issues)
    full_packs = _FULL_PACKS.search(text) is not None
    for delivery in proposal.deliveries:
        received: dict[str, Decimal] = defaultdict(Decimal)
        for item in delivery.items:
            line = lines_by_id[item.purchase_order_item_id]
            planned[delivery.planned_delivery_date][item.purchase_order_item_id] += item.quantity
            for unit in limits:
                if (factor := _unit_factor(line, unit)) is not None:
                    received[unit] += item.quantity / factor
            if (
                full_packs
                and line.packing_policy != "PARTIAL_ALLOWED"
                and (not line.shipper_size or item.quantity % line.shipper_size)
            ):
                issues.append(f"The PO requires full packs for line {line.line_number}.")
        for unit, limit in limits.items():
            if received[unit] > limit:
                issues.append(f"The PO limits each shipment to {limit} {unit}.")
    if exact_dates - planned.keys() or (len(exact_dates) > 1 and planned.keys() - exact_dates):
        issues.append("Use the shipment dates stated on the PO.")
    if deadlines and any(day > min(deadlines) for day in planned):
        issues.append(f"The PO requires delivery by {min(deadlines).isoformat()}.")
    if earliest and any(day < max(earliest) for day in planned):
        issues.append(f"The PO requires delivery on or after {max(earliest).isoformat()}.")
    if _WEEKDAYS.search(text) and any(day.weekday() >= 5 for day in planned):
        issues.append("The PO requires shipments on weekdays.")

    packing_issues: list[str] = []
    for clause in clauses:
        if clause.kind != "exact":
            continue
        actual = planned.get(clause.day, {})
        for item_id, quantity in _exact_allocations(clause, context.lines, issues).items():
            line = lines_by_id[item_id]
            if _full_packs_required(line, full_packs) and (not line.shipper_size or quantity % line.shipper_size):
                packing_issues.append(
                    f"The PO requests {quantity} {line.standard_unit} of line {line.line_number} "
                    f"on {clause.day.isoformat()}, which cannot be allocated in full packs. Confirm the allocation."
                )
            elif actual.get(item_id, Decimal(0)) != quantity:
                issues.append(
                    f"The PO requests {quantity} {line.standard_unit} of line {line.line_number} "
                    f"on {clause.day.isoformat()}. Confirm the allocation."
                )
        if issue := _check_priority(clause, context.lines, limits, planned):
            issues.append(issue)
    return list(dict.fromkeys(packing_issues if only_incompatible_packing else [*packing_issues, *issues]))[:10]


def add_receiving_window_notes(context: SuggestionContext, proposal: AIReadySuggestion) -> AIReadySuggestion:
    """Keep explicitly stated time windows with the affected shipment's notes."""
    windows: dict[date | None, set[tuple[str, str]]] = defaultdict(set)
    for sentence in _CLAUSE.split(context.delivery_instructions or ""):
        if matches := _WINDOW.findall(sentence):
            dated = list(_dated_clauses(sentence, include_windows=True))
            scope = dated[0].day if len(dated) == 1 and dated[0].kind == "exact" else None
            windows[scope].update(matches)
    if not windows:
        return proposal
    deliveries = []
    for delivery in proposal.deliveries:
        applicable = windows[None] | windows[delivery.planned_delivery_date]
        notes = delivery.notes or ""
        missing = applicable - set(_WINDOW.findall(notes))
        if missing:
            added = "\n".join(f"Receiving window {start} to {end}." for start, end in sorted(missing))
            existing = notes[: 9999 - len(added)].rstrip()
            delivery = delivery.model_copy(update={"notes": f"{existing}\n{added}" if existing else added})
        deliveries.append(delivery)
    return proposal.model_copy(update={"deliveries": deliveries})
