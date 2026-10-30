import { describe, expect, it } from 'vitest';
import type { ProductDetails } from '@/infra/api/po-automation/contracts/products';
import {
    emptyProductDraft,
    newSlabDraft,
    productDraftFromDetails,
    trimDecimal,
    validateProductDraft,
    type ProductDraft,
} from './product-form';

function draft(overrides: Partial<ProductDraft> = {}): ProductDraft {
    return {
        sku: ' DEMO-L243-050 ',
        name: ' LOCTITE 243 ',
        uom: 'Bottle',
        shipperSize: '24',
        listPrice: '850',
        discountSlabs: [],
        ...overrides,
    };
}

function slab(minQuantity: string, maxQuantity: string, discountPct: string) {
    return { ...newSlabDraft(), minQuantity, maxQuantity, discountPct };
}

describe('product form validation', () => {
    it('builds a trimmed API input with null for an open-ended slab', () => {
        const result = validateProductDraft(
            draft({ discountSlabs: [slab('1', '47', '0'), slab(' 48 ', '95', '5'), slab('96', ' ', '10')] }),
        );
        expect(result.errors).toEqual({});
        expect(result.input).toEqual({
            sku: 'DEMO-L243-050',
            name: 'LOCTITE 243',
            uom: 'Bottle',
            shipperSize: 24,
            listPrice: '850',
            discountSlabs: [
                { minQuantity: '1', maxQuantity: '47', discountPct: '0' },
                { minQuantity: '48', maxQuantity: '95', discountPct: '5' },
                { minQuantity: '96', maxQuantity: null, discountPct: '10' },
            ],
        });
    });

    it('requires every product field and rejects invalid numbers', () => {
        const result = validateProductDraft({ ...emptyProductDraft(), shipperSize: '0', listPrice: '1.12345' });
        expect(result.input).toBeNull();
        expect(result.errors).toEqual({
            sku: 'products.form.errors.required',
            name: 'products.form.errors.required',
            uom: 'products.form.errors.required',
            shipperSize: 'products.form.errors.shipperSize',
            listPrice: 'products.form.errors.price',
        });
        expect(validateProductDraft(draft({ shipperSize: '2.5' })).errors.shipperSize).toBe(
            'products.form.errors.shipperSize',
        );
        expect(validateProductDraft(draft({ shipperSize: '4294967296' })).errors.shipperSize).toBe(
            'products.form.errors.shipperSize',
        );
        expect(validateProductDraft(draft({ listPrice: '-1' })).errors.listPrice).toBe('products.form.errors.price');
        expect(validateProductDraft(draft({ listPrice: '0' })).errors).toEqual({});
    });

    it('checks each slab range and discount', () => {
        const result = validateProductDraft(
            draft({ discountSlabs: [slab('0', '', '5'), slab('10', '5', '5'), slab('20', '1.2345', '100.01')] }),
        );
        expect(result.errors).toEqual({
            'discountSlabs.0.minQuantity': 'products.form.errors.minQuantity',
            'discountSlabs.1.maxQuantity': 'products.form.errors.maxBelowMin',
            'discountSlabs.2.maxQuantity': 'products.form.errors.quantity',
            'discountSlabs.2.discountPct': 'products.form.errors.discount',
        });
    });

    it('flags overlapping slabs, including slabs after an open-ended one', () => {
        expect(
            validateProductDraft(draft({ discountSlabs: [slab('50', '', '5'), slab('1', '50', '0')] })).errors,
        ).toEqual({ 'discountSlabs.0': 'products.form.errors.overlap' });
        expect(
            validateProductDraft(draft({ discountSlabs: [slab('1', '', '0'), slab('100', '', '5')] })).errors,
        ).toEqual({ 'discountSlabs.1': 'products.form.errors.overlap' });
        // Gaps between slabs are allowed; quantities in a gap get no discount.
        expect(
            validateProductDraft(draft({ discountSlabs: [slab('48', '95', '5'), slab('200', '', '12')] })).errors,
        ).toEqual({});
    });
});

describe('product drafts', () => {
    it('removes wire trailing zeros when editing an existing product', () => {
        expect(trimDecimal('850.0000')).toBe('850');
        expect(trimDecimal('7.500')).toBe('7.5');
        expect(trimDecimal('100')).toBe('100');

        const product: ProductDetails = {
            id: 4,
            sku: 'DEMO-L243-050',
            name: 'LOCTITE 243',
            uom: 'Bottle',
            shipperSize: 24,
            listPrice: '850.0000',
            updatedAt: '2026-10-30T10:00:00Z',
            createdAt: '2026-10-30T10:00:00Z',
            discountSlabs: [{ id: 1, minQuantity: '96.000', maxQuantity: null, discountPct: '10.00' }],
        };
        const result = productDraftFromDetails(product);
        expect(result).toMatchObject({ shipperSize: '24', listPrice: '850' });
        expect(result.discountSlabs).toEqual([
            { key: expect.any(String), minQuantity: '96', maxQuantity: '', discountPct: '10' },
        ]);
    });
});
