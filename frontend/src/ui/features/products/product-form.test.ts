import { describe, expect, it } from 'vitest';
import type { ProductDetails } from '@/infra/api/po-automation/contracts/products';
import {
    emptyProductDraft,
    newSlabDraft,
    newUnitConversionDraft,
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
        taxRate: '18.00',
        discountSlabs: [],
        unitConversions: [],
        ...overrides,
    };
}

function slab(minQuantity: string, maxQuantity: string, discountPct: string) {
    return { ...newSlabDraft(), minQuantity, maxQuantity, discountPct };
}

function conversion(alternateUnit: string, factor: string) {
    return { ...newUnitConversionDraft(), alternateUnit, factor };
}

describe('product form validation', () => {
    it('builds a trimmed API input with null for an open-ended slab', () => {
        const result = validateProductDraft(
            draft({ discountSlabs: [slab('1', '47.001', '0'), slab(' 48 ', '95.001', '5'), slab('96', ' ', '10')] }),
        );
        expect(result.errors).toEqual({});
        expect(result.input).toEqual({
            sku: 'DEMO-L243-050',
            name: 'LOCTITE 243',
            uom: 'Bottle',
            shipperSize: 24,
            listPrice: '850',
            taxRate: '18.00',
            discountSlabs: [
                { minQuantity: '1', maxQuantity: '47', discountPct: '0' },
                { minQuantity: '48', maxQuantity: '95', discountPct: '5' },
                { minQuantity: '96', maxQuantity: null, discountPct: '10' },
            ],
            unitConversions: [],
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
            taxRate: 'products.form.errors.taxRate',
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
            validateProductDraft(draft({ discountSlabs: [slab('50', '', '5'), slab('1', '50.001', '0')] })).errors,
        ).toEqual({ 'discountSlabs.0': 'products.form.errors.overlap' });
        expect(
            validateProductDraft(draft({ discountSlabs: [slab('1', '', '0'), slab('100', '', '5')] })).errors,
        ).toEqual({ 'discountSlabs.1': 'products.form.errors.overlap' });
        // Gaps between slabs are allowed; quantities in a gap get no discount.
        expect(
            validateProductDraft(draft({ discountSlabs: [slab('48', '95', '5'), slab('200', '', '12')] })).errors,
        ).toEqual({});
    });

    it('preserves exact conversion factors and checks duplicate or invalid rules', () => {
        expect(
            validateProductDraft(
                draft({ unitConversions: [conversion(' Carton ', '20'), conversion(' mL ', '0.001000')] }),
            ).input?.unitConversions,
        ).toEqual([
            { alternateUnit: 'Carton', factor: '20' },
            { alternateUnit: 'mL', factor: '0.001000' },
        ]);
        const invalid = validateProductDraft(
            draft({
                unitConversions: [
                    conversion(' bOTTLE ', '0'),
                    conversion(' Big   Carton ', '20'),
                    conversion('big carton', '20.0000001'),
                ],
            }),
        );
        expect(invalid.input).toBeNull();
        expect(invalid.errors).toEqual({
            'unitConversions.0.alternateUnit': 'products.form.conversions.sameUnit',
            'unitConversions.0.factor': 'products.form.conversions.invalidFactor',
            'unitConversions.2.alternateUnit': 'products.form.conversions.duplicate',
            'unitConversions.2.factor': 'products.form.conversions.factorPrecision',
        });
    });
});

describe('product drafts', () => {
    it.each(['Bottle', 'KG'])('round-trips clean exclusive boundaries for %s without changing discounts', (uom) => {
        const product: ProductDetails = {
            id: 1,
            sku: 'DEMO',
            name: 'Demo',
            uom,
            shipperSize: 1,
            listPrice: '100',
            taxRate: '18.00',
            createdAt: '2026-11-07T00:00:00Z',
            updatedAt: '2026-11-07T00:00:00Z',
            unitConversions: [],
            discountSlabs: [
                { id: 1, minQuantity: '100.000', maxQuantity: '499.999', discountPct: '2.00' },
                { id: 2, minQuantity: '500.000', maxQuantity: null, discountPct: '4.00' },
            ],
        };
        const editor = productDraftFromDetails(product);
        expect(editor.discountSlabs.map((row) => row.maxQuantity)).toEqual(['500', '']);
        const result = validateProductDraft(editor);
        expect(result.errors).toEqual({});
        expect(result.input?.discountSlabs).toEqual([
            { minQuantity: '100', maxQuantity: '499.999', discountPct: '2' },
            { minQuantity: '500', maxQuantity: null, discountPct: '4' },
        ]);
    });

    it('handles adjacent, fractional, equal, and maximum supported quantity boundaries exactly', () => {
        expect(
            validateProductDraft(draft({ discountSlabs: [slab('100', '500', '2'), slab('500', '', '4')] })).errors,
        ).toEqual({});
        expect(
            validateProductDraft(draft({ discountSlabs: [slab('0.001', '0.002', '2')] })).input?.discountSlabs[0]
                .maxQuantity,
        ).toBe('0.001');
        expect(
            validateProductDraft(draft({ discountSlabs: [slab('100', '100', '2')] })).errors[
                'discountSlabs.0.maxQuantity'
            ],
        ).toBe('products.form.errors.maxBelowMin');
        expect(validateProductDraft(draft({ discountSlabs: [slab('100', '0', '2')] })).input).toBeNull();
        expect(
            validateProductDraft(draft({ discountSlabs: [slab('100', '1000000000000000', '2')] })).input
                ?.discountSlabs[0].maxQuantity,
        ).toBe('999999999999999.999');
        expect(
            validateProductDraft(draft({ discountSlabs: [slab('100', '1000000000000000.001', '2')] })).input,
        ).toBeNull();
    });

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
            taxRate: '18.00',
            updatedAt: '2026-10-30T10:00:00Z',
            createdAt: '2026-10-30T10:00:00Z',
            discountSlabs: [{ id: 1, minQuantity: '96.000', maxQuantity: null, discountPct: '10.00' }],
            unitConversions: [{ alternateUnit: 'Carton', factor: '24.000000' }],
        };
        const result = productDraftFromDetails(product);
        expect(result).toMatchObject({ shipperSize: '24', listPrice: '850' });
        expect(result.discountSlabs).toEqual([
            { key: expect.any(String), minQuantity: '96', maxQuantity: '', discountPct: '10' },
        ]);
        expect(result.unitConversions).toEqual([{ key: expect.any(String), alternateUnit: 'Carton', factor: '24' }]);
    });
});
