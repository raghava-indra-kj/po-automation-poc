import { describe, expect, it } from 'vitest';
import type { ExtractedPO } from '@/infra/api/po-automation/contracts/common';
import { buildReviewPatch, clonePO, isReviewDirty, newReviewItem, validateReviewPatch } from './review-draft';

function po(): ExtractedPO {
    return {
        poNumber: 'VRB-101',
        poDate: '2026-10-09',
        currency: 'INR',
        buyer: { name: 'Velvet Roots', address: null, gstin: null },
        supplier: { name: 'Color Labs', address: null, gstin: null },
        billTo: { name: null, address: null },
        shipTo: { name: null, address: null },
        items: [
            {
                lineNumber: 1,
                productCode: 'HC-1',
                description: 'Hair color',
                hsnCode: null,
                quantity: '3.000',
                uom: 'pcs',
                packSize: null,
                unitPrice: '245.0000',
                taxRate: null,
                lineAmount: '735.00',
            },
            {
                lineNumber: 2,
                productCode: 'HC-2',
                description: 'Developer',
                hsnCode: null,
                quantity: '2.000',
                uom: 'pcs',
                packSize: null,
                unitPrice: '300.0000',
                taxRate: null,
                lineAmount: '600.00',
            },
        ],
        totals: { subtotal: '1335.00', discountAmount: null, taxRate: null, taxAmount: null, grandTotal: '1335.00' },
        requestedDeliveryDate: null,
        deliveryInstructions: null,
        paymentTerms: null,
        notes: null,
    };
}

describe('review draft and PATCH contract', () => {
    it('does not mutate saved extraction data while editing', () => {
        const saved = po();
        const edited = clonePO(saved);
        edited.buyer.name = 'Updated';
        edited.items[0].quantity = '9.000';
        expect(saved.buyer.name).toBe('Velvet Roots');
        expect(saved.items[0].quantity).toBe('3.000');
        expect(isReviewDirty(saved, edited)).toBe(true);
        expect(isReviewDirty(saved, clonePO(saved))).toBe(false);
    });

    it('sends changed header fields only, not items when they were not changed', () => {
        const saved = po();
        const edited = clonePO(saved);
        edited.buyer.name = 'New Buyer';
        edited.notes = 'Check source document';
        const patch = buildReviewPatch(saved, edited);
        expect(patch).toEqual({ buyer: { name: 'New Buyer' }, notes: 'Check source document' });
        expect(patch).not.toHaveProperty('items');
    });

    it('sends the entire item collection whenever a line item changes', () => {
        const saved = po();
        const edited = clonePO(saved);
        edited.items[1].quantity = '4.000';
        const patch = buildReviewPatch(saved, edited);
        expect(patch).toHaveProperty('items');
        expect(patch.items).toHaveLength(2);
        expect(patch.items?.[0].productCode).toBe('HC-1');
        expect(patch.items?.[1].quantity).toBe('4.000');
    });

    it('rejects malformed numeric input without sending a PATCH', () => {
        const saved = po();
        const edited = clonePO(saved);
        edited.items[0].quantity = 'not-a-number';
        const result = validateReviewPatch(saved, edited);
        expect(result.success).toBe(false);
        if (!result.success) expect(result.errors['items[0].quantity']).toBeTruthy();
    });

    it('prepares a new empty line with a unique number and nullable fields', () => {
        const fresh = newReviewItem(po().items);
        expect(fresh.lineNumber).toBe(3);
        expect(fresh.quantity).toBeNull();
        expect(fresh.productCode).toBeNull();
    });
});
