import type { CalendarDate } from '@internationalized/date';
import {
    type AcceptedPlanningLine,
    type DeliveryPlanInput,
    type DeliveryPlanSuggestion,
    type DeliveryPlanningDetails,
    type PackingPolicy,
} from '@/infra/api/po-automation/contracts/delivery-plans';
import { nextWorkingDay, upcomingRequestedDate } from './delivery-plan-dates';

export type DeliveryDraft = {
    key: number;
    date: string | null;
    notes: string | null;
    quantities: Record<number, string>;
};

export type PlanDraft = { deliveries: DeliveryDraft[]; splitReason: string | null };

const quantityScale = 1000n;

/** Match DECIMAL(18,3) without rounding allocations through a floating-point number. */
export function quantityUnits(value: string): bigint | null {
    const trimmed = value.trim();
    if (!trimmed) return 0n;
    if (trimmed === '.') return null;
    const text = trimmed.startsWith('.') ? `0${trimmed}` : trimmed;
    if (!/^\d{1,15}(?:\.\d{0,3})?$/.test(text)) return null;
    const [whole, fraction = ''] = text.split('.');
    return BigInt(whole) * quantityScale + BigInt(fraction.padEnd(3, '0'));
}

export function quantityText(value: bigint): string {
    const sign = value < 0n ? '-' : '';
    const units = value < 0n ? -value : value;
    const fraction = (units % quantityScale).toString().padStart(3, '0').replace(/0+$/, '');
    return `${sign}${units / quantityScale}${fraction ? `.${fraction}` : ''}`;
}

function acceptedQuantities(lines: AcceptedPlanningLine[]): Record<number, string> {
    return Object.fromEntries(lines.map((line) => [line.id, quantityText(quantityUnits(line.quantity) ?? 0n)]));
}

function deliveryDraft(key: number, source?: DeliveryPlanInput['deliveries'][number]): DeliveryDraft {
    return {
        key,
        date: source?.plannedDeliveryDate ?? null,
        notes: source?.notes ?? null,
        quantities: Object.fromEntries(
            (source?.items ?? []).map((item) => [
                item.purchaseOrderItemId,
                quantityText(quantityUnits(item.quantity) ?? 0n),
            ]),
        ),
    };
}

export function createPlanDraft(details: DeliveryPlanningDetails, current: CalendarDate): PlanDraft {
    const saved = details.plan?.deliveries;
    const initialArrival = details.plan
        ? null
        : (upcomingRequestedDate(details.requestedDeliveryDate, current) ?? nextWorkingDay(current));
    return {
        deliveries: saved?.length
            ? saved.map((delivery) => deliveryDraft(delivery.id, delivery))
            : [
                  {
                      ...deliveryDraft(0),
                      date: initialArrival?.toString() ?? null,
                      quantities: details.plan ? {} : acceptedQuantities(details.lines),
                  },
              ],
        splitReason: details.plan?.splitReason ?? null,
    };
}

export function planDraftFromSuggestion(
    suggestion: DeliveryPlanSuggestion,
    details: DeliveryPlanningDetails,
): PlanDraft | null {
    if (
        suggestion.status !== 'ready' ||
        suggestion.orderId !== details.orderId ||
        suggestion.baseRevision !== (details.plan?.revision ?? null) ||
        details.plan?.status === 'CONFIRMED'
    ) {
        return null;
    }
    return {
        deliveries: suggestion.deliveries.map((delivery, index) => deliveryDraft(index, delivery)),
        splitReason: suggestion.splitReason,
    };
}

export function addDelivery(draft: PlanDraft): PlanDraft {
    const key = Math.max(0, ...draft.deliveries.map((delivery) => delivery.key)) + 1;
    return { ...draft, deliveries: [...draft.deliveries, deliveryDraft(key)] };
}

export function makeSingleDelivery(draft: PlanDraft, lines: AcceptedPlanningLine[]): PlanDraft {
    return {
        ...draft,
        deliveries: [{ ...draft.deliveries[0], quantities: acceptedQuantities(lines) }],
        splitReason: null,
    };
}

export function lineTotals(line: AcceptedPlanningLine, draft: PlanDraft) {
    const approved = quantityUnits(line.quantity) ?? 0n;
    const allocated = draft.deliveries.reduce(
        (total, delivery) => total + (quantityUnits(delivery.quantities[line.id] ?? '') ?? 0n),
        0n,
    );
    return { approved, allocated, remaining: approved - allocated };
}

type PackingBasis = { unit: string; size: number; policy: PackingPolicy };

export function packingBasis(line: AcceptedPlanningLine): PackingBasis | null {
    if (line.planningUom && line.shipperSizeSnapshot !== null && line.packingPolicy) {
        return { unit: line.planningUom, size: line.shipperSizeSnapshot, policy: line.packingPolicy };
    }
    return null;
}

function matchesPacking(quantity: bigint, basis: PackingBasis) {
    return basis.policy !== 'FULL_SHIPPERS' || quantity % (BigInt(basis.size) * quantityScale) === 0n;
}

export function secondShipmentRemainder(draft: PlanDraft, lines: AcceptedPlanningLine[]): Record<number, string> {
    const [first, second] = draft.deliveries;
    if (draft.deliveries.length !== 2) return {};
    if (!lines.some((line) => (quantityUnits(first.quantities[line.id] ?? '') ?? 0n) > 0n)) return {};

    return Object.fromEntries(
        lines.flatMap((line) => {
            if (second.quantities[line.id]?.trim()) return [];
            const basis = packingBasis(line);
            const firstQuantity = quantityUnits(first.quantities[line.id] ?? '');
            const accepted = quantityUnits(line.quantity);
            if (!basis || firstQuantity === null || accepted === null || !matchesPacking(firstQuantity, basis)) {
                return [];
            }
            const remaining = accepted - firstQuantity;
            return remaining > 0n && matchesPacking(remaining, basis) ? [[line.id, quantityText(remaining)]] : [];
        }),
    );
}

type Issue =
    | { key: 'excessQuantity'; values: { allocated: string; accepted: string; excess: string } }
    | { key: 'incompleteQuantity'; values: { remaining: string } }
    | { key: 'invalidPackQuantity'; values: { size: number } }
    | {
          key: 'invalidQuantity' | 'missingDate' | 'missingSplitReason' | 'emptyDelivery' | 'missingPacking';
          values?: never;
      };

export type PlanIssues = Record<string, Issue>;

export function validatePlan(draft: PlanDraft, lines: AcceptedPlanningLine[], confirm: boolean): PlanIssues {
    const issues: PlanIssues = {};
    if (confirm && draft.deliveries.length > 1 && !draft.splitReason?.trim()) {
        issues.splitReason = { key: 'missingSplitReason' };
    }
    for (const delivery of draft.deliveries) {
        if (confirm && !delivery.date) issues[`date-${delivery.key}`] = { key: 'missingDate' };
        if (confirm && !lines.some((line) => (quantityUnits(delivery.quantities[line.id] ?? '') ?? 0n) > 0n)) {
            issues[`delivery-${delivery.key}`] = { key: 'emptyDelivery' };
        }
    }
    for (const line of lines) {
        const { approved, allocated, remaining } = lineTotals(line, draft);
        if (remaining < 0n) {
            issues[`total-${line.id}`] = {
                key: 'excessQuantity',
                values: {
                    allocated: quantityText(allocated),
                    accepted: quantityText(approved),
                    excess: quantityText(-remaining),
                },
            };
        } else if (confirm && remaining > 0n) {
            issues[`total-${line.id}`] = { key: 'incompleteQuantity', values: { remaining: quantityText(remaining) } };
        }
        const basis = packingBasis(line);
        if (confirm && !basis) issues[`packing-${line.id}`] = { key: 'missingPacking' };
        for (const delivery of draft.deliveries) {
            const key = `allocation-${delivery.key}-${line.id}`;
            const quantity = quantityUnits(delivery.quantities[line.id] ?? '');
            if (quantity === null) {
                issues[key] = { key: 'invalidQuantity' };
            } else if (confirm && basis && !matchesPacking(quantity, basis)) {
                issues[key] = { key: 'invalidPackQuantity', values: { size: basis.size } };
            }
        }
    }
    return issues;
}

export function planInput(details: DeliveryPlanningDetails, draft: PlanDraft): DeliveryPlanInput {
    return {
        revision: details.plan?.revision ?? null,
        splitReason: draft.splitReason?.trim() || null,
        deliveries: draft.deliveries.map((delivery) => ({
            plannedDeliveryDate: delivery.date,
            notes: delivery.notes?.trim() || null,
            items: details.lines.flatMap((line) => {
                const quantity = quantityUnits(delivery.quantities[line.id] ?? '');
                return quantity && quantity > 0n
                    ? [{ purchaseOrderItemId: line.id, quantity: quantityText(quantity) }]
                    : [];
            }),
        })),
    };
}
