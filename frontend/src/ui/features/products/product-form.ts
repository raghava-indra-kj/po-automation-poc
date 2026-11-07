import { trimDecimal } from '@/core/formatting/decimal';
import { MAX_SHIPPER_SIZE, type ProductDetails, type ProductInput } from '@/infra/api/po-automation/contracts/products';

/** maxQuantity is an exclusive upper bound in the editor. API bounds remain inclusive. */
export type SlabDraft = { key: string; minQuantity: string; maxQuantity: string; discountPct: string };
export type UnitConversionDraft = { key: string; alternateUnit: string; factor: string };
export type ProductDraft = {
    sku: string;
    name: string;
    uom: string;
    shipperSize: string;
    listPrice: string;
    taxRate: string;
    discountSlabs: SlabDraft[];
    unitConversions: UnitConversionDraft[];
};

export type ProductFormErrorKey =
    | 'products.form.errors.required'
    | 'products.form.errors.shipperSize'
    | 'products.form.errors.price'
    | 'products.form.errors.taxRate'
    | 'products.form.errors.minQuantity'
    | 'products.form.errors.quantity'
    | 'products.form.errors.maxBelowMin'
    | 'products.form.errors.discount'
    | 'products.form.errors.overlap'
    | 'products.form.errors.duplicateSku'
    | 'products.form.conversions.requiredUnit'
    | 'products.form.conversions.duplicate'
    | 'products.form.conversions.sameUnit'
    | 'products.form.conversions.invalidFactor'
    | 'products.form.conversions.factorPrecision';

/** Field paths: `sku`, `listPrice`, `discountSlabs.0.minQuantity`, and `discountSlabs.0` for a whole slab row. */
export type ProductFormErrors = Record<string, ProductFormErrorKey>;

// Digit limits match the backend DECIMAL(18,4), DECIMAL(18,3) and DECIMAL(5,2) columns.
const PRICE_PATTERN = /^\d{1,14}(?:\.\d{1,4})?$/;
const QUANTITY_PATTERN = /^\d{1,15}(?:\.\d{1,3})?$/;
const UPPER_QUANTITY_PATTERN = /^\d{1,16}(?:\.\d{1,3})?$/;
const MAX_UPPER_QUANTITY = 1_000_000_000_000_000n * 10_000n;
const DISCOUNT_PATTERN = /^\d{1,3}(?:\.\d{1,2})?$/;
const WHOLE_NUMBER_PATTERN = /^\d{1,10}$/;
const FACTOR_PATTERN = /^\d{1,12}(?:\.\d{1,6})?$/;

let slabKeySequence = 0;
let unitConversionKeySequence = 0;

export function newSlabDraft(): SlabDraft {
    slabKeySequence += 1;
    return { key: `slab-${slabKeySequence}`, minQuantity: '', maxQuantity: '', discountPct: '' };
}

export function newUnitConversionDraft(): UnitConversionDraft {
    unitConversionKeySequence += 1;
    return { key: `unit-conversion-${unitConversionKeySequence}`, alternateUnit: '', factor: '' };
}

export function emptyProductDraft(): ProductDraft {
    return {
        sku: '',
        name: '',
        uom: '',
        shipperSize: '',
        listPrice: '',
        taxRate: '',
        discountSlabs: [],
        unitConversions: [],
    };
}

export { trimDecimal };

export function productDraftFromDetails(product: ProductDetails): ProductDraft {
    return {
        sku: product.sku,
        name: product.name,
        uom: product.uom,
        shipperSize: String(product.shipperSize),
        listPrice: trimDecimal(product.listPrice),
        taxRate: trimDecimal(product.taxRate),
        discountSlabs: product.discountSlabs.map((slab) => ({
            ...newSlabDraft(),
            minQuantity: trimDecimal(slab.minQuantity),
            maxQuantity: slab.maxQuantity === null ? '' : shiftQuantityBound(slab.maxQuantity, 10n),
            discountPct: trimDecimal(slab.discountPct),
        })),
        unitConversions: product.unitConversions.map(({ alternateUnit, factor }) => ({
            ...newUnitConversionDraft(),
            alternateUnit,
            factor: trimDecimal(factor),
        })),
    };
}

/** Exact comparison of non-negative decimal strings without floating-point conversion. */
function scaled(value: string): bigint {
    const [whole, fraction = ''] = value.split('.');
    return BigInt(whole) * 10_000n + BigInt(fraction.padEnd(4, '0'));
}

/** One supported quantity step is 0.001, or 10 units of the exact comparison scale. */
function shiftQuantityBound(value: string, change: bigint): string {
    const shifted = scaled(value) + change;
    const fraction = (shifted % 10_000n).toString().padStart(4, '0').replace(/0+$/, '');
    return `${shifted / 10_000n}${fraction ? `.${fraction}` : ''}`;
}

function unitKey(unit: string): string {
    return unit.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Validate editor bounds, then convert them to the API's inclusive quantity ranges. */
export function validateProductDraft(draft: ProductDraft): { errors: ProductFormErrors; input: ProductInput | null } {
    const errors: ProductFormErrors = {};
    const sku = draft.sku.trim();
    const name = draft.name.trim();
    const uom = draft.uom.trim();
    const shipperSize = draft.shipperSize.trim();
    const listPrice = draft.listPrice.trim();
    const taxRate = draft.taxRate.trim();

    if (!sku) errors.sku = 'products.form.errors.required';
    if (!name) errors.name = 'products.form.errors.required';
    if (!uom) errors.uom = 'products.form.errors.required';
    if (!WHOLE_NUMBER_PATTERN.test(shipperSize) || Number(shipperSize) < 1 || Number(shipperSize) > MAX_SHIPPER_SIZE) {
        errors.shipperSize = 'products.form.errors.shipperSize';
    }
    if (!PRICE_PATTERN.test(listPrice)) errors.listPrice = 'products.form.errors.price';
    if (!DISCOUNT_PATTERN.test(taxRate) || scaled(taxRate) > scaled('100'))
        errors.taxRate = 'products.form.errors.taxRate';

    const slabs = draft.discountSlabs.map((slab, index) => {
        const path = `discountSlabs.${index}`;
        const minQuantity = slab.minQuantity.trim();
        const maxQuantity = slab.maxQuantity.trim();
        const discountPct = slab.discountPct.trim();
        const minValid = QUANTITY_PATTERN.test(minQuantity) && scaled(minQuantity) > 0n;
        const maxValid =
            !maxQuantity ||
            (UPPER_QUANTITY_PATTERN.test(maxQuantity) &&
                scaled(maxQuantity) > 0n &&
                scaled(maxQuantity) <= MAX_UPPER_QUANTITY);

        if (!minValid) errors[`${path}.minQuantity`] = 'products.form.errors.minQuantity';
        if (!maxValid) errors[`${path}.maxQuantity`] = 'products.form.errors.quantity';
        else if (minValid && maxQuantity && scaled(maxQuantity) <= scaled(minQuantity)) {
            errors[`${path}.maxQuantity`] = 'products.form.errors.maxBelowMin';
        }
        if (!DISCOUNT_PATTERN.test(discountPct) || scaled(discountPct) > scaled('100')) {
            errors[`${path}.discountPct`] = 'products.form.errors.discount';
        }
        return { index, minQuantity, maxQuantity: maxQuantity || null, discountPct, rangeValid: minValid && maxValid };
    });

    // Editor upper bounds are exclusive. Adjacent slabs may share a boundary.
    const ordered = slabs
        .filter((slab) => slab.rangeValid)
        .sort((a, b) => {
            const difference = scaled(a.minQuantity) - scaled(b.minQuantity);
            return difference === 0n ? a.index - b.index : difference < 0n ? -1 : 1;
        });
    for (let position = 1; position < ordered.length; position += 1) {
        const previous = ordered[position - 1];
        const current = ordered[position];
        if (previous.maxQuantity === null || scaled(current.minQuantity) < scaled(previous.maxQuantity)) {
            errors[`discountSlabs.${current.index}`] = 'products.form.errors.overlap';
        }
    }

    const standardUnit = unitKey(uom);
    const seenUnits = new Set<string>();
    const unitConversions = draft.unitConversions.map((rule, index) => {
        const path = `unitConversions.${index}`;
        const alternateUnit = rule.alternateUnit.trim();
        const key = unitKey(alternateUnit);
        const factor = rule.factor.trim();
        if (!key) errors[`${path}.alternateUnit`] = 'products.form.conversions.requiredUnit';
        else if (key === standardUnit) errors[`${path}.alternateUnit`] = 'products.form.conversions.sameUnit';
        else if (seenUnits.has(key)) errors[`${path}.alternateUnit`] = 'products.form.conversions.duplicate';
        seenUnits.add(key);

        if (!/^\d+(?:\.\d+)?$/.test(factor) || !/[1-9]/.test(factor)) {
            errors[`${path}.factor`] = 'products.form.conversions.invalidFactor';
        } else if (!FACTOR_PATTERN.test(factor)) {
            errors[`${path}.factor`] = 'products.form.conversions.factorPrecision';
        }
        return { alternateUnit, factor };
    });

    if (Object.keys(errors).length > 0) return { errors, input: null };
    return {
        errors,
        input: {
            sku,
            name,
            uom,
            shipperSize: Number(shipperSize),
            listPrice,
            taxRate,
            discountSlabs: slabs.map(({ minQuantity, maxQuantity, discountPct }) => ({
                minQuantity,
                maxQuantity: maxQuantity === null ? null : shiftQuantityBound(maxQuantity, -10n),
                discountPct,
            })),
            unitConversions,
        },
    };
}
