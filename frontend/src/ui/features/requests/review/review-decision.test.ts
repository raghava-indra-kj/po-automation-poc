import { describe, expect, it } from 'vitest';
import type { ExtractedPO } from '@/infra/api/po-automation/contracts/common';
import { acceptanceIssues, rejectionReasonIssue } from './review-decision';

const validPO: ExtractedPO = {
    poNumber: 'PO-123',
    poDate: '2026-10-09',
    currency: 'INR',
    buyer: { name: 'Buyer', address: null, gstin: null },
    supplier: { name: 'Supplier', address: null, gstin: null },
    billTo: { name: null, address: null },
    shipTo: { name: null, address: null },
    items: [
        {
            lineNumber: 1,
            description: 'Color cream',
            quantity: '2.000',
            productCode: 'HC-1N',
            hsnCode: null,
            uom: 'pieces',
            unitPrice: '245',
            taxRate: '18',
            lineAmount: null,
        },
    ],
    totals: { subtotal: null, taxAmount: null, grandTotal: null },
    requestedDeliveryDate: null,
    deliveryInstructions: null,
    paymentTerms: null,
    notes: null,
};

describe('local acceptance guidance', () => {
    it('matches required PO header and item fields without requiring optional data', () => {
        expect(acceptanceIssues(validPO)).toEqual([]);
        const incomplete: ExtractedPO = {
            ...validPO,
            poNumber: '  ',
            poDate: null,
            buyer: { ...validPO.buyer, name: null },
            supplier: { ...validPO.supplier, name: '' },
            items: [],
        };
        expect(acceptanceIssues(incomplete).map((issue) => issue.path)).toEqual([
            'poNumber',
            'poDate',
            'buyer.name',
            'supplier.name',
            'items',
        ]);
    });
    it('checks every line for a description and positive numeric quantity', () => {
        const invalid: ExtractedPO = {
            ...validPO,
            items: [
                { ...validPO.items[0], description: null, quantity: '0' },
                { ...validPO.items[0], lineNumber: 2, description: 'Developer', quantity: null },
            ],
        };
        expect(acceptanceIssues(invalid)).toEqual([
            { path: 'items[0].description', kind: 'required' },
            { path: 'items[0].quantity', kind: 'positive' },
            { path: 'items[1].quantity', kind: 'positive' },
        ]);
    });
    it('requires everything a line amount is calculated from', () => {
        const blank: ExtractedPO = {
            ...validPO,
            items: [{ ...validPO.items[0], productCode: ' ', uom: null, unitPrice: null, taxRate: null }],
        };
        expect(acceptanceIssues(blank).map((issue) => issue.path)).toEqual([
            'items[0].productCode',
            'items[0].uom',
            'items[0].unitPrice',
            'items[0].taxRate',
        ]);
    });
    it('enforces a trimmed, non-empty, maximum 1000-character rejection reason', () => {
        expect(rejectionReasonIssue('  ')).toBe('required');
        expect(rejectionReasonIssue('Wrong supplier')).toBeNull();
        expect(rejectionReasonIssue('x'.repeat(1000))).toBeNull();
        expect(rejectionReasonIssue('x'.repeat(1001))).toBe('tooLong');
    });
});
