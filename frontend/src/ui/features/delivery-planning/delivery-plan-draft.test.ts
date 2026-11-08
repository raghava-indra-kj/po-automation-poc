import { describe, expect, it, vi } from 'vitest';
import type { DeliveryPlanningDetails } from '@/infra/api/po-automation/contracts/delivery-plans';
import { suggestDeliveryPlan } from '@/infra/api/po-automation/delivery-plans';
import { planDraftFromSuggestion, planInput, validatePlan } from './delivery-plan-draft';

const request = vi.hoisted(() => vi.fn());
vi.mock('@/infra/api/api-client', () => ({ createApiClient: () => ({ request }) }));

const details: DeliveryPlanningDetails = {
    orderId: 1,
    poNumber: 'DEMO-004',
    buyerName: 'Sahyadri Flexible Packaging Pvt Ltd',
    shipToName: null,
    shipToAddress: 'Ambad',
    requestedDeliveryDate: '2026-11-20',
    lines: [
        {
            id: 12,
            lineNumber: 1,
            productId: 1,
            productImageUrl: null,
            productCode: '2789092',
            description: 'Windscreen adhesive',
            quantity: '24.000',
            uom: 'Cartridge',
            planningUom: 'Cartridge',
            shipperSizeSnapshot: 12,
            packingPolicy: 'FULL_SHIPPERS',
        },
    ],
    plan: null,
};

const ready = {
    status: 'ready',
    orderId: 1,
    baseRevision: null,
    splitReason: 'Two booked receiving slots',
    deliveries: [
        {
            plannedDeliveryDate: '2026-11-16',
            notes: 'Receiving window 09:00 to 12:00.',
            items: [{ purchaseOrderItemId: 12, quantity: '12.000' }],
        },
        { plannedDeliveryDate: '2026-11-20', notes: null, items: [{ purchaseOrderItemId: 12, quantity: '12' }] },
    ],
};

describe('shipment suggestion mapping', () => {
    it('maps a verified split into the existing editable draft and save payload without rounding', async () => {
        request.mockResolvedValueOnce(ready);
        const suggestion = await suggestDeliveryPlan(details.orderId);
        expect(request).toHaveBeenLastCalledWith({
            method: 'POST',
            url: '/purchase-orders/1/delivery-plan/suggestion',
            signal: undefined,
        });
        const draft = planDraftFromSuggestion(suggestion, details);
        expect(draft).not.toBeNull();
        if (!draft) throw new Error('Expected a matching editable shipment proposal.');
        expect(draft.deliveries[0]).toMatchObject({
            date: '2026-11-16',
            notes: 'Receiving window 09:00 to 12:00.',
            quantities: { 12: '12' },
        });
        expect(validatePlan(draft, details.lines, true)).toEqual({});
        expect(planInput(details, draft)).toEqual({
            revision: null,
            splitReason: ready.splitReason,
            deliveries: [
                { ...ready.deliveries[0], items: [{ purchaseOrderItemId: 12, quantity: '12' }] },
                ready.deliveries[1],
            ],
        });
    });

    it('keeps clarification and stale proposals out of the editor', async () => {
        request
            .mockResolvedValueOnce({ ...ready, baseRevision: 2 })
            .mockResolvedValueOnce({
                status: 'needs_clarification',
                orderId: 1,
                baseRevision: null,
                issues: [{ question: 'Confirm the receiving date.', options: [] }],
            });
        expect(planDraftFromSuggestion(await suggestDeliveryPlan(1), details)).toBeNull();
        expect(planDraftFromSuggestion(await suggestDeliveryPlan(1), details)).toBeNull();
    });
});
