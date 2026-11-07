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
        const saved = clonePO(po());
        const edited = clonePO(saved);
        edited.buyer.name = 'Updated';
        edited.items[0].quantity = '9.000';
        expect(saved.buyer.name).toBe('Velvet Roots');
        expect(saved.items[0].quantity).toBe('3');
        expect(isReviewDirty(saved, edited)).toBe(true);
        expect(isReviewDirty(saved, clonePO(saved))).toBe(false);
    });

    it('sends changed header fields only, not items when they were not changed', () => {
        const saved = clonePO(po());
        const edited = clonePO(saved);
        edited.buyer.name = 'New Buyer';
        edited.notes = 'Check source document';
        const patch = buildReviewPatch(saved, edited);
        expect(patch).toEqual({ buyer: { name: 'New Buyer' }, notes: 'Check source document' });
        expect(patch).not.toHaveProperty('items');
    });

    it('sends the entire item collection whenever a line item changes', () => {
        const saved = clonePO(po());
        const edited = clonePO(saved);
        edited.items[1].quantity = '4.000';
        const patch = buildReviewPatch(saved, edited);
        expect(patch).toHaveProperty('items');
        expect(patch.items).toHaveLength(2);
        expect(patch.items?.[0].productCode).toBe('HC-1');
        expect(patch.items?.[1].quantity).toBe('4.000');
    });

    it('rejects malformed numeric input without sending a PATCH', () => {
        const saved = clonePO(po());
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

    it.each(['buyer', 'supplier', 'billTo', 'shipTo'] as const)(
        'limits edited %s addresses to 500 characters',
        (section) => {
            const saved = clonePO(po());
            const edited = clonePO(saved);
            edited[section].address = 'a'.repeat(500);
            expect(validateReviewPatch(saved, edited).success).toBe(true);
            edited[section].address += 'a';
            const result = validateReviewPatch(saved, edited);
            expect(result.success).toBe(false);
            if (!result.success) expect(result.errors[`${section}.address`]).toBe('too_long:500');
        },
    );

    it('preserves a historical long address while saving an unrelated change', () => {
        const saved = clonePO(po());
        saved.buyer.address = 'a'.repeat(800);
        const edited = clonePO(saved);
        edited.notes = 'Checked';
        expect(buildReviewPatch(saved, edited)).toEqual({ notes: 'Checked' });
    });

    it('matches the API quantity precision while accepting insignificant trailing zeroes', () => {
        const saved = clonePO(po());
        const edited = clonePO(saved);
        edited.items[0].quantity = '1.2340';
        expect(validateReviewPatch(saved, edited).success).toBe(true);
        edited.items[0].quantity = '1.2345';
        const result = validateReviewPatch(saved, edited);
        if (result.success) throw new Error('Expected precision validation');
        expect(result.errors['items[0].quantity']).toBe('decimal_places:3');
    });
});
