import { z } from 'zod';
import { requestPOApi } from './client';
import { pageParamsSchema } from './contracts/common';

export const customerScopeSchema = z.enum(['purchase-orders', 'requests']);
export type CustomerScope = z.infer<typeof customerScopeSchema>;
const customerQuerySchema = pageParamsSchema.extend({
    scope: customerScopeSchema,
    search: z.string().max(200).optional(),
});
const customerListSchema = z.strictObject({
    items: z.array(z.strictObject({ name: z.string().min(1).max(255) })),
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1),
    total: z.number().int().min(0),
    totalPages: z.number().int().min(0),
});

export function lookupCustomers(query: z.infer<typeof customerQuerySchema>, signal?: AbortSignal) {
    return requestPOApi(
        { method: 'GET', url: '/customers', params: customerQuerySchema.parse(query), signal },
        customerListSchema,
    );
}
