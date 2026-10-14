import { z } from 'zod';
import { dateSchema } from './common';

export const filterAmountSchema = z.string().regex(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,2})?$/);
const filterDateSchema = dateSchema.refine((value) => !value.startsWith('0000-'));
export const poListFilterShape = {
    dateFrom: filterDateSchema.optional(),
    dateTo: filterDateSchema.optional(),
    customer: z.string().trim().min(1).max(255).optional(),
    minAmount: filterAmountSchema.optional(),
    maxAmount: filterAmountSchema.optional(),
};
export const poListFiltersSchema = z.object(poListFilterShape);
export type POListFilters = z.infer<typeof poListFiltersSchema>;
export const poFilterKeys = ['dateFrom', 'dateTo', 'customer', 'minAmount', 'maxAmount'] as const;

function cents(amount: string) {
    const [whole, fraction = ''] = amount.split('.');
    return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

export function filterRangeError(filters: POListFilters): 'dateRange' | 'amountRange' | undefined {
    if (filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo) return 'dateRange';
    if (filters.minAmount && filters.maxAmount && cents(filters.minAmount) > cents(filters.maxAmount))
        return 'amountRange';
}

export function refinePOListFilters(filters: POListFilters, context: z.RefinementCtx) {
    const error = filterRangeError(filters);
    if (error)
        context.addIssue({
            code: 'custom',
            path: [error === 'dateRange' ? 'dateTo' : 'maxAmount'],
            message: 'Invalid range.',
        });
}

export function readPOListFilters(params: URLSearchParams): POListFilters {
    const filters: POListFilters = {};
    for (const key of poFilterKeys) {
        const parsed = poListFilterShape[key].safeParse(params.get(key));
        if (parsed.success && parsed.data !== undefined) filters[key] = parsed.data;
    }
    // Invalid bookmarks must not generate invalid API requests.
    if (filterRangeError(filters) === 'dateRange') {
        delete filters.dateFrom;
        delete filters.dateTo;
    }
    if (filterRangeError(filters) === 'amountRange') {
        delete filters.minAmount;
        delete filters.maxAmount;
    }
    return filters;
}

export function writePOListFilters(params: URLSearchParams, changes: Partial<POListFilters>) {
    let changed = false;
    for (const key of poFilterKeys) {
        if (!(key in changes)) continue;
        changed = true;
        const value = changes[key]?.trim();
        if (value) params.set(key, value);
        else params.delete(key);
    }
    if (changed) params.delete('page');
}

export function hasPOListFilters(filters: POListFilters) {
    return poFilterKeys.some((key) => filters[key] !== undefined);
}

export function pickPOListFilters(filters: POListFilters): POListFilters {
    return Object.fromEntries(
        poFilterKeys.filter((key) => filters[key] !== undefined).map((key) => [key, filters[key]]),
    );
}
