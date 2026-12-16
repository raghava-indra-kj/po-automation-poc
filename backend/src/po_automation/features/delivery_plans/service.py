"""Save and confirm a single delivery plan against immutable accepted quantities."""

import re
from collections import defaultdict
from datetime import UTC, datetime, timedelta, timezone
from decimal import Decimal

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from ...api.errors import ApiException
from ...api.schema import ApiSchema
from ...infra.ai.client import JsonAIClient
from ...infra.database.models.delivery_plans import DeliveryPlan, PlannedDelivery, PlannedDeliveryItem
from ...infra.database.models.orders import PurchaseOrder, PurchaseOrderItem
from ...infra.database.models.products import Product
from ...infra.database.models.resolutions import PoLineResolution
from ..line_checks.contracts import UnitConversion
from ..processing.contracts import ProcessingFailure
from ..processing.service import utc_database_now
from ..products.contracts import normalize_unit
from ..products.images import product_image_url
from .contracts import (
    AcceptedPlanningLine,
    DeliveryAllocation,
    DeliveryDetails,
    DeliveryPlanDetails,
    DeliveryPlanInput,
    DeliveryPlanningDetails,
    PlannedDeliveryInput,
)
from .customer_constraints import add_receiving_window_notes, customer_constraint_issues
from .suggestion_ai import generate_suggestion
from .suggestion_contracts import (
    AIReadySuggestion,
    ClarificationIssue,
    ClarificationSuggestion,
    ConfirmedUnitConversion,
    DeliveryPlanSuggestion,
    ReadySuggestion,
    ReviewerAnswer,
    SuggestionContext,
    SuggestionLine,
)

_INDIA_TIME = timezone(timedelta(hours=5, minutes=30))
_INVALID_AI_RESPONSES = {"ai.invalid_response", "ai.invalid_json", "ai.invalid_schema", "ai.response_too_large"}


class SuggestionFailure(ApiException):
    """An expected AI failure with a safe, feature-specific HTTP response."""

    def __init__(self, status: int, code: str, detail: str, *, retryable: bool = False) -> None:
        super().__init__(
            status,
            "Shipment suggestion unavailable",
            detail,
            f"delivery_plans.{code}",
            data={"retryable": retryable},
        )


def _dto[T: ApiSchema](schema: type[T], **data: object) -> T:
    return schema.model_validate(data, by_name=True)


def _invalid(reason: str, field: str, detail: str, **data: object) -> ApiException:
    return ApiException(
        422,
        "Invalid delivery plan",
        detail,
        "delivery_plans.invalid_plan",
        data={"field": field, "reason": reason, **data},
    )


def _editable_revision(plan: DeliveryPlan | None) -> int | None:
    if plan is not None and plan.status == "CONFIRMED":
        raise ApiException(
            409, "Plan already confirmed", "This delivery plan is read-only.", "delivery_plans.already_confirmed"
        )
    return plan.revision if plan is not None else None


def _stale_revision(current_revision: int | None) -> ApiException:
    return ApiException(
        409,
        "Delivery plan changed",
        "Reload the delivery plan before saving another change.",
        "delivery_plans.stale_revision",
        data={"currentRevision": current_revision},
    )


def _confirmed_conversions(
    session: Session, source_request_id: int, lines: list[PurchaseOrderItem]
) -> dict[int, ConfirmedUnitConversion]:
    """Use the last applicable resolution for each surviving accepted line."""
    history = session.execute(
        select(PoLineResolution.line_number, PoLineResolution.action, PoLineResolution.unit_conversion)
        .where(
            PoLineResolution.request_id == source_request_id,
            PoLineResolution.action.in_(("CONFIRM_CONVERSION", "REMOVE_LINE", "MAP_PRODUCT")),
        )
        .order_by(PoLineResolution.id)
    )
    snapshots = {number: snapshot if action == "CONFIRM_CONVERSION" else None for number, action, snapshot in history}
    conversions = {}
    for line in lines:
        snapshot = snapshots.get(line.line_number)
        if snapshot is None:
            continue
        try:
            conversion = UnitConversion.model_validate(snapshot)
        except ValidationError:
            continue
        if (
            conversion.product_id == line.product_id
            and normalize_unit(conversion.standard_unit) == normalize_unit(line.planning_uom)
            and conversion.factor.is_finite()
            and conversion.factor > 0
            and conversion.alternate_unit.strip()
        ):
            conversions[line.id] = _dto(
                ConfirmedUnitConversion, alternate_unit=conversion.alternate_unit, factor=conversion.factor
            )
    return conversions


def _validate_plan(body: DeliveryPlanInput, lines: dict[int, PurchaseOrderItem], *, confirm: bool) -> None:
    if confirm and not body.deliveries:
        raise _invalid("no_deliveries", "deliveries", "Add a delivery before confirming the plan.")
    if confirm and len(body.deliveries) > 1 and not body.split_reason:
        raise _invalid("missing_split_reason", "splitReason", "Enter a reason for multiple deliveries.")

    totals: dict[int, Decimal] = defaultdict(Decimal)
    for delivery_index, delivery in enumerate(body.deliveries):
        path = f"deliveries[{delivery_index}]"
        if confirm and delivery.planned_delivery_date is None:
            raise _invalid("missing_delivery_date", f"{path}.plannedDeliveryDate", "Enter a planned arrival date.")
        if confirm and not delivery.items:
            raise _invalid("empty_delivery", f"{path}.items", "Allocate at least one item to each delivery.")

        seen: set[int] = set()
        for item_index, allocation in enumerate(delivery.items):
            line_id = allocation.purchase_order_item_id
            item_path = f"{path}.items[{item_index}]"
            line = lines.get(line_id)
            if line is None:
                raise _invalid(
                    "unknown_line", f"{item_path}.purchaseOrderItemId", "This line is not on the accepted order."
                )
            if line_id in seen:
                raise _invalid("duplicate_allocation", item_path, "Allocate each order line once per delivery.")
            seen.add(line_id)

            totals[line_id] += allocation.quantity
            if totals[line_id] > line.quantity:
                raise _invalid(
                    "excess_allocation",
                    f"{item_path}.quantity",
                    f"Line {line.line_number} is allocated above its accepted quantity.",
                    purchaseOrderItemId=line_id,
                    allocatedQuantity=str(totals[line_id]),
                    acceptedQuantity=str(line.quantity),
                )
            if confirm:
                if line.planning_uom is None or line.shipper_size_snapshot is None or line.packing_policy is None:
                    raise _invalid(
                        "packing_basis_required",
                        item_path,
                        f"Line {line.line_number} has no packing rule saved on the accepted PO.",
                        purchaseOrderItemId=line_id,
                    )
                if line.packing_policy == "FULL_SHIPPERS" and allocation.quantity % line.shipper_size_snapshot:
                    raise _invalid(
                        "invalid_pack_quantity",
                        f"{item_path}.quantity",
                        f"Allocate line {line.line_number} in multiples of {line.shipper_size_snapshot}.",
                        purchaseOrderItemId=line_id,
                        shipperSizeSnapshot=line.shipper_size_snapshot,
                    )

    if confirm:
        for line_id, line in lines.items():
            if totals[line_id] != line.quantity:
                raise _invalid(
                    "incomplete_allocation",
                    "deliveries",
                    f"Allocate the full accepted quantity for line {line.line_number}.",
                    purchaseOrderItemId=line_id,
                    allocatedQuantity=str(totals[line_id]),
                    acceptedQuantity=str(line.quantity),
                )


def _suggestion_issues(
    context: SuggestionContext,
    proposal: AIReadySuggestion,
    body: DeliveryPlanInput,
    lines: dict[int, PurchaseOrderItem],
) -> list[str]:
    try:
        _validate_plan(body, lines, confirm=True)
    except ApiException as exc:
        # An explicit customer split can itself conflict with packing. Report the
        # PO conflict when every allocation points to a known accepted line.
        if (exc.data or {}).get("reason") == "invalid_pack_quantity" and all(
            item.purchase_order_item_id in lines for delivery in body.deliveries for item in delivery.items
        ):
            issues = customer_constraint_issues(context, proposal, only_incompatible_packing=True)
            if issues:
                return issues
        raise SuggestionFailure(502, "invalid_suggestion", "The AI plan did not match the accepted order.") from None
    return customer_constraint_issues(context, proposal)


def _plain_issue(issue: ClarificationIssue) -> ClarificationIssue:
    """Questions name a line by its number; internal ids mean nothing to the reviewer."""
    return issue.model_copy(update={"question": re.sub(r"\s*\(purchaseOrderItemId \d+\)", "", issue.question)})


class DeliveryPlanService:
    def __init__(self, factory: sessionmaker[Session], *, ai_client: JsonAIClient | None = None) -> None:
        self.factory = factory
        self.ai_client = ai_client

    def get(self, order_id: int) -> DeliveryPlanningDetails:
        with self.factory() as session:
            order = self._order(session, order_id)
            plan = self._plan(session, order_id)
            return self._details(session, order, self._lines(session, order_id), plan)

    def save_draft(self, order_id: int, body: DeliveryPlanInput) -> DeliveryPlanningDetails:
        return self._write(order_id, body, confirm=False)

    def confirm(self, order_id: int, body: DeliveryPlanInput) -> DeliveryPlanningDetails:
        return self._write(order_id, body, confirm=True)

    def suggest(self, order_id: int, answers: list[ReviewerAnswer] | None = None) -> DeliveryPlanSuggestion:
        client = self.ai_client
        if client is None:
            raise SuggestionFailure(503, "suggestion_unavailable", "AI shipment planning is unavailable.")

        with self.factory() as session:
            order = self._order(session, order_id)
            identity = (order.source_request_id, order.accepted_at)
            revision = _editable_revision(self._plan(session, order_id))
            lines = self._lines(session, order_id)
            conversions = _confirmed_conversions(session, order.source_request_id, lines)
            context = _dto(
                SuggestionContext,
                po_number=order.po_number,
                current_date=datetime.now(_INDIA_TIME).date(),
                ship_to_name=order.ship_to_name,
                ship_to_address=order.ship_to_address,
                requested_delivery_date=order.requested_delivery_date,
                delivery_instructions=order.delivery_instructions,
                reviewer_answers=answers or [],
                lines=[
                    _dto(
                        SuggestionLine,
                        purchase_order_item_id=line.id,
                        line_number=line.line_number,
                        product_code=line.product_code,
                        description=line.description[:255],
                        quantity=line.quantity,
                        standard_unit=line.planning_uom,
                        shipper_size=line.shipper_size_snapshot,
                        packing_policy=line.packing_policy,
                        conversion=conversions.get(line.id),
                    )
                    for line in lines
                ],
            )

        # Release the database connection before waiting for the configured provider.
        try:
            proposal = generate_suggestion(client, context)
        except ProcessingFailure as exc:
            if exc.code in _INVALID_AI_RESPONSES:
                raise SuggestionFailure(502, "invalid_suggestion", "AI returned an invalid shipment plan.") from None
            raise SuggestionFailure(
                504 if exc.code == "ai.timeout" else 503 if exc.http_status == 429 else 502,
                "suggestion_failed",
                "Could not generate a shipment plan.",
                retryable=exc.retryable,
            ) from None
        except ValidationError:
            raise SuggestionFailure(502, "invalid_suggestion", "AI returned an invalid shipment plan.") from None

        with self.factory() as session:
            order = self._order(session, order_id)
            current_revision = _editable_revision(self._plan(session, order_id))
            if (order.source_request_id, order.accepted_at) != identity or current_revision != revision:
                raise _stale_revision(current_revision)
            if proposal.status == "ready":
                by_id = {line.id: line for line in self._lines(session, order_id)}
                body = _dto(DeliveryPlanInput, split_reason=proposal.split_reason, deliveries=proposal.deliveries)
                found = _suggestion_issues(context, proposal, body, by_id)
                if not found:
                    if any(delivery.planned_delivery_date < context.current_date for delivery in proposal.deliveries):
                        raise SuggestionFailure(
                            502, "invalid_suggestion", "The AI plan contains an expected delivery date in the past."
                        )
                    proposal = add_receiving_window_notes(context, proposal)
                    return _dto(
                        ReadySuggestion,
                        status=proposal.status,
                        order_id=order_id,
                        base_revision=revision,
                        split_reason=body.split_reason if len(proposal.deliveries) > 1 else None,
                        deliveries=proposal.deliveries,
                    )
                issues = [_dto(ClarificationIssue, question=text) for text in found]
            else:
                issues = proposal.issues
            return _dto(
                ClarificationSuggestion,
                status="needs_clarification",
                order_id=order_id,
                base_revision=revision,
                issues=[_plain_issue(issue) for issue in issues],
            )

    def _write(self, order_id: int, body: DeliveryPlanInput, *, confirm: bool) -> DeliveryPlanningDetails:
        with self.factory.begin() as session:
            # The order lock serializes first saves and coordinates with demo reset.
            order = self._order(session, order_id, lock=True)
            plan = self._plan(session, order_id, lock=True)
            current_revision = _editable_revision(plan)
            if body.revision != current_revision:
                raise _stale_revision(current_revision)

            lines = self._lines(session, order_id)
            by_id = {line.id: line for line in lines}
            _validate_plan(body, by_id, confirm=confirm)

            now = utc_database_now()
            if plan is None:
                plan = DeliveryPlan(purchase_order_id=order.id, revision=1, created_at=now)
                session.add(plan)
            else:
                plan.revision += 1
            plan.status = "CONFIRMED" if confirm else "DRAFT"
            plan.split_reason = body.split_reason
            plan.confirmed_at = now if confirm else None
            plan.updated_at = now
            session.flush()
            self._save_children(session, plan, body.deliveries)
            return self._details(session, order, lines, plan)

    @staticmethod
    def _order(session: Session, order_id: int, *, lock: bool = False) -> PurchaseOrder:
        query = select(PurchaseOrder).where(PurchaseOrder.id == order_id)
        order = session.scalar(query.with_for_update() if lock else query)
        if order is None:
            raise ApiException(404, "Not found", "Purchase order was not found.", "orders.not_found")
        return order

    @staticmethod
    def _plan(session: Session, order_id: int, *, lock: bool = False) -> DeliveryPlan | None:
        query = select(DeliveryPlan).where(DeliveryPlan.purchase_order_id == order_id)
        return session.scalar(query.with_for_update() if lock else query)

    @staticmethod
    def _lines(session: Session, order_id: int) -> list[PurchaseOrderItem]:
        return list(
            session.scalars(
                select(PurchaseOrderItem)
                .where(PurchaseOrderItem.purchase_order_id == order_id)
                .order_by(PurchaseOrderItem.line_number)
            )
        )

    @staticmethod
    def _children(session: Session, plan: DeliveryPlan) -> tuple[list[PlannedDelivery], list[PlannedDeliveryItem]]:
        deliveries = list(
            session.scalars(
                select(PlannedDelivery).where(PlannedDelivery.plan_id == plan.id).order_by(PlannedDelivery.sequence_no)
            )
        )
        allocations = list(
            session.scalars(
                select(PlannedDeliveryItem)
                .join(PlannedDelivery, PlannedDeliveryItem.planned_delivery_id == PlannedDelivery.id)
                .where(PlannedDelivery.plan_id == plan.id)
                .order_by(PlannedDeliveryItem.purchase_order_item_id)
            )
        )
        return deliveries, allocations

    def _save_children(self, session: Session, plan: DeliveryPlan, inputs: list[PlannedDeliveryInput]) -> None:
        deliveries, allocations = self._children(session, plan)
        by_sequence = {delivery.sequence_no: delivery for delivery in deliveries}
        by_allocation = {(item.planned_delivery_id, item.purchase_order_item_id): item for item in allocations}
        saved: list[PlannedDelivery] = []
        for sequence, body in enumerate(inputs, start=1):
            delivery = by_sequence.pop(sequence, None)
            if delivery is None:
                delivery = PlannedDelivery(
                    plan_id=plan.id, purchase_order_id=plan.purchase_order_id, sequence_no=sequence
                )
                session.add(delivery)
            delivery.planned_delivery_date = body.planned_delivery_date
            delivery.notes = body.notes
            saved.append(delivery)
        session.flush()

        for delivery, body in zip(saved, inputs, strict=True):
            for allocation in body.items:
                key = (delivery.id, allocation.purchase_order_item_id)
                item = by_allocation.pop(key, None)
                if item is None:
                    item = PlannedDeliveryItem(
                        planned_delivery_id=delivery.id,
                        purchase_order_id=plan.purchase_order_id,
                        purchase_order_item_id=allocation.purchase_order_item_id,
                    )
                    session.add(item)
                item.quantity = allocation.quantity
        for item in by_allocation.values():
            session.delete(item)
        session.flush()
        for delivery in by_sequence.values():
            session.delete(delivery)
        session.flush()

    def _details(
        self,
        session: Session,
        order: PurchaseOrder,
        lines: list[PurchaseOrderItem],
        plan: DeliveryPlan | None,
    ) -> DeliveryPlanningDetails:
        images = {
            product_id: url
            for product_id, image_file, image_url in session.execute(
                select(Product.id, Product.image_file, Product.image_url).where(
                    Product.id.in_({line.product_id for line in lines})
                )
            )
            if (url := product_image_url(product_id, image_file, image_url))
        }
        plan_details = None
        if plan is not None:
            deliveries, allocations = self._children(session, plan)
            grouped: dict[int, list[DeliveryAllocation]] = defaultdict(list)
            for item in allocations:
                grouped[item.planned_delivery_id].append(
                    DeliveryAllocation.model_validate(item, by_name=True, from_attributes=True)
                )
            plan_details = _dto(
                DeliveryPlanDetails,
                id=plan.id,
                status=plan.status,
                revision=plan.revision,
                split_reason=plan.split_reason,
                confirmed_at=plan.confirmed_at.replace(tzinfo=UTC) if plan.confirmed_at is not None else None,
                created_at=plan.created_at.replace(tzinfo=UTC),
                updated_at=plan.updated_at.replace(tzinfo=UTC),
                deliveries=[
                    _dto(
                        DeliveryDetails,
                        id=delivery.id,
                        sequence_no=delivery.sequence_no,
                        planned_delivery_date=delivery.planned_delivery_date,
                        notes=delivery.notes,
                        items=grouped[delivery.id],
                    )
                    for delivery in deliveries
                ],
            )
        return _dto(
            DeliveryPlanningDetails,
            order_id=order.id,
            po_number=order.po_number,
            buyer_name=order.buyer_name,
            ship_to_name=order.ship_to_name,
            ship_to_address=order.ship_to_address,
            requested_delivery_date=order.requested_delivery_date,
            lines=[
                AcceptedPlanningLine.model_validate(line, by_name=True, from_attributes=True).model_copy(
                    update={"product_image_url": images.get(line.product_id)}
                )
                for line in lines
            ],
            plan=plan_details,
        )
