import { describe, expect, it } from 'vitest';
import { filterRangeError, readPOListFilters } from './list-filters';
import { ordersQuerySchema } from './orders';
import { requestsQuerySchema } from './requests';
import { parseOrderListFilters, withOrderListFilters } from '@/ui/features/purchase-orders/orders-filters';
import { parseRequestListFilters, withRequestListFilters } from '@/ui/features/requests/requests-filters';

describe('shared PO list filter contracts and URL state', () => {
    it('validates inclusive ranges without rounding large amounts', () => {
        expect(filterRangeError({ minAmount: '9007199254740992.01', maxAmount: '9007199254740992.00' })).toBe(
            'amountRange',
        );
        expect(filterRangeError({ minAmount: '0', maxAmount: '0' })).toBeUndefined();
        for (const schema of [ordersQuerySchema, requestsQuerySchema]) {
            expect(
                schema.safeParse({
                    dateFrom: '2026-10-01',
                    dateTo: '2026-10-31',
                    minAmount: '0',
                    customer: '  Alpha Ltd  ',
                }).success,
            ).toBe(true);
            expect(schema.safeParse({ minAmount: '-1' }).success).toBe(false);
            expect(schema.safeParse({ minAmount: '1.001' }).success).toBe(false);
            expect(schema.safeParse({ minAmount: '1e4' }).success).toBe(false);
            expect(schema.safeParse({ minAmount: '10', maxAmount: '9' }).success).toBe(false);
            expect(schema.safeParse({ dateFrom: '2026-11-01', dateTo: '2026-10-01' }).success).toBe(false);
        }
    });

    it('drops invalid bookmark fields and ranges, and preserves independently valid fields', () => {
        expect(readPOListFilters(new URLSearchParams('dateFrom=wrong&minAmount=NaN&customer=Alpha'))).toEqual({
            customer: 'Alpha',
        });
        expect(
            readPOListFilters(new URLSearchParams('dateFrom=2026-11-01&dateTo=2026-10-01&minAmount=10&maxAmount=9')),
        ).toEqual({});
    });

    it('retains common filters across page/sort changes and clears them without losing search', () => {
        for (const [parse, write] of [
            [parseOrderListFilters, withOrderListFilters],
            [parseRequestListFilters, withRequestListFilters],
        ] as const) {
            const current = new URLSearchParams(
                'page=5&search=Hair&source=EMAIL&customer=Alpha&dateFrom=2026-10-01&minAmount=0&other=keep',
            );
            expect(parse(current)).toMatchObject({ customer: 'Alpha', dateFrom: '2026-10-01', minAmount: '0' });
            const changed = write(current, { maxAmount: '50000' });
            expect(changed.get('page')).toBeNull();
            const paged = write(changed, { page: 2 });
            expect(paged.get('customer')).toBe('Alpha');
            expect(paged.get('dateFrom')).toBe('2026-10-01');
            expect(paged.get('maxAmount')).toBe('50000');
            const cleared = write(paged, {
                customer: undefined,
                dateFrom: undefined,
                dateTo: undefined,
                minAmount: undefined,
                maxAmount: undefined,
            });
            expect(cleared.get('search')).toBe('Hair');
            expect(cleared.get('source')).toBe('EMAIL');
            expect(cleared.get('other')).toBe('keep');
            expect(readPOListFilters(cleared)).toEqual({});
        }
    });
});
