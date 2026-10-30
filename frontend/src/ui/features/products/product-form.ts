import { MAX_SHIPPER_SIZE, type ProductDetails, type ProductInput } from '@/infra/api/po-automation/contracts/products';

export type SlabDraft = { key: string; minQuantity: string; maxQuantity: string; discountPct: string };
export type ProductDraft = {
    sku: string;
    name: string;
    uom: string;
    shipperSize: string;
    listPrice: string;
    discountSlabs: SlabDraft[];
};

export type ProductFormErrorKey =
    | 'products.form.errors.required'
    | 'products.form.errors.shipperSize'
    | 'products.form.errors.price'
    | 'products.form.errors.minQuantity'
    | 'products.form.errors.quantity'
    | 'products.form.errors.maxBelowMin'
    | 'products.form.errors.discount'
    | 'products.form.errors.overlap'
    | 'products.form.errors.duplicateSku';

/** Field paths: `sku`, `listPrice`, `discountSlabs.0.minQuantity`, and `discountSlabs.0` for a whole slab row. */
export type ProductFormErrors = Record<string, ProductFormErrorKey>;

// Digit limits match the backend DECIMAL(18,4), DECIMAL(18,3) and DECIMAL(5,2) columns.
const PRICE_PATTERN = /^\d{1,14}(?:\.\d{1,4})?$/;
const QUANTITY_PATTERN = /^\d{1,15}(?:\.\d{1,3})?$/;
const DISCOUNT_PATTERN = /^\d{1,3}(?:\.\d{1,2})?$/;
const WHOLE_NUMBER_PATTERN = /^\d{1,10}$/;

let slabKeySequence = 0;

export function newSlabDraft(): SlabDraft {
    slabKeySequence += 1;
    return { key: `slab-${slabKeySequence}`, minQuantity: '', maxQuantity: '', discountPct: '' };
}

export function emptyProductDraft(): ProductDraft {
    return { sku: '', name: '', uom: '', shipperSize: '', listPrice: '', discountSlabs: [] };
}

/** Wire decimals carry trailing zeros (e.g. "850.0000"); show the plain value in editable fields. */
export function trimDecimal(value: string): string {
    return value.includes('.') ? value.replace(/\.?0+$/, '') : value;
}

export function productDraftFromDetails(product: ProductDetails): ProductDraft {
    return {
        sku: product.sku,
        name: product.name,
        uom: product.uom,
        shipperSize: String(product.shipperSize),
        listPrice: trimDecimal(product.listPrice),
        discountSlabs: product.discountSlabs.map((slab) => ({
            ...newSlabDraft(),
            minQuantity: trimDecimal(slab.minQuantity),
            maxQuantity: slab.maxQuantity === null ? '' : trimDecimal(slab.maxQuantity),
            discountPct: trimDecimal(slab.discountPct),
        })),
    };
}

/** Exact comparison of non-negative decimal strings without floating-point conversion. */
function scaled(value: string): bigint {
    const [whole, fraction = ''] = value.split('.');
    return BigInt(whole) * 10_000n + BigInt(fraction.padEnd(4, '0'));
}

/** Mirrors the backend rules so most mistakes are shown before saving. */
export function validateProductDraft(draft: ProductDraft): { errors: ProductFormErrors; input: ProductInput | null } {
    const errors: ProductFormErrors = {};
    const sku = draft.sku.trim();
    const name = draft.name.trim();
    const uom = draft.uom.trim();
    const shipperSize = draft.shipperSize.trim();
    const listPrice = draft.listPrice.trim();

    if (!sku) errors.sku = 'products.form.errors.required';
    if (!name) errors.name = 'products.form.errors.required';
    if (!uom) errors.uom = 'products.form.errors.required';
    if (!WHOLE_NUMBER_PATTERN.test(shipperSize) || Number(shipperSize) < 1 || Number(shipperSize) > MAX_SHIPPER_SIZE) {
        errors.shipperSize = 'products.form.errors.shipperSize';
    }
    if (!PRICE_PATTERN.test(listPrice)) errors.listPrice = 'products.form.errors.price';

    const slabs = draft.discountSlabs.map((slab, index) => {
        const path = `discountSlabs.${index}`;
        const minQuantity = slab.minQuantity.trim();
        const maxQuantity = slab.maxQuantity.trim();
        const discountPct = slab.discountPct.trim();
        const minValid = QUANTITY_PATTERN.test(minQuantity) && scaled(minQuantity) > 0n;
        const maxValid = !maxQuantity || QUANTITY_PATTERN.test(maxQuantity);

        if (!minValid) errors[`${path}.minQuantity`] = 'products.form.errors.minQuantity';
        if (!maxValid) errors[`${path}.maxQuantity`] = 'products.form.errors.quantity';
        else if (minValid && maxQuantity && scaled(maxQuantity) < scaled(minQuantity)) {
            errors[`${path}.maxQuantity`] = 'products.form.errors.maxBelowMin';
        }
        if (!DISCOUNT_PATTERN.test(discountPct) || scaled(discountPct) > scaled('100')) {
            errors[`${path}.discountPct`] = 'products.form.errors.discount';
        }
        return { index, minQuantity, maxQuantity: maxQuantity || null, discountPct, rangeValid: minValid && maxValid };
    });

    // Ranges are inclusive, so a slab must start after the previous one ends; an open-ended slab must be last.
    const ordered = slabs
        .filter((slab) => slab.rangeValid)
        .sort((a, b) => {
            const difference = scaled(a.minQuantity) - scaled(b.minQuantity);
            return difference === 0n ? a.index - b.index : difference < 0n ? -1 : 1;
        });
    for (let position = 1; position < ordered.length; position += 1) {
        const previous = ordered[position - 1];
        const current = ordered[position];
        if (previous.maxQuantity === null || scaled(current.minQuantity) <= scaled(previous.maxQuantity)) {
            errors[`discountSlabs.${current.index}`] = 'products.form.errors.overlap';
        }
    }

    if (Object.keys(errors).length > 0) return { errors, input: null };
    return {
        errors,
        input: {
            sku,
            name,
            uom,
            shipperSize: Number(shipperSize),
            listPrice,
            discountSlabs: slabs.map(({ minQuantity, maxQuantity, discountPct }) => ({
                minQuantity,
                maxQuantity,
                discountPct,
            })),
        },
    };
}
