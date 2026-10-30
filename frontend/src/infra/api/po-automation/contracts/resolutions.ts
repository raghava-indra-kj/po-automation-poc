import { z } from 'zod';
import { timestampSchema } from './common';

export const lineIssueSchema = z.enum([
    'PRICE_MISMATCH',
    'MISSING_PO_PRICE',
    'NOT_SUPPLIED',
    'MISSING_CODE',
    'NOT_FULL_SHIPPERS',
    'BELOW_ONE_SHIPPER',
]);
export const resolutionActionSchema = z.enum([
    'USE_OUR_PRICE',
    'KEEP_CUSTOMER_PRICE',
    'MAP_PRODUCT',
    'REMOVE_LINE',
    'APPLY_ROUNDED_QTY',
    'ROUND_UP_TO_ONE_SHIPPER',
    'KEEP_AS_ORDERED',
]);

export type LineIssue = z.infer<typeof lineIssueSchema>;
export type ResolutionAction = z.infer<typeof resolutionActionSchema>;

/** Which actions resolve which issue, matching the backend rules. */
export const allowedActions: Record<LineIssue, ResolutionAction[]> = {
    PRICE_MISMATCH: ['USE_OUR_PRICE', 'KEEP_CUSTOMER_PRICE', 'REMOVE_LINE'],
    MISSING_PO_PRICE: ['USE_OUR_PRICE', 'REMOVE_LINE'],
    NOT_SUPPLIED: ['MAP_PRODUCT', 'REMOVE_LINE'],
    MISSING_CODE: ['MAP_PRODUCT', 'REMOVE_LINE'],
    NOT_FULL_SHIPPERS: ['APPLY_ROUNDED_QTY', 'KEEP_AS_ORDERED'],
    BELOW_ONE_SHIPPER: ['ROUND_UP_TO_ONE_SHIPPER', 'KEEP_AS_ORDERED', 'REMOVE_LINE'],
};

/** One recorded reviewer action; it survives the line being removed. */
export const lineResolutionSchema = z.strictObject({
    id: z.number().int(),
    lineNumber: z.number().int().min(1),
    issue: lineIssueSchema,
    action: resolutionActionSchema,
    field: z.enum(['unit_price', 'quantity', 'product_code']).nullable(),
    oldValue: z.string().nullable(),
    newValue: z.string().nullable(),
    note: z.string().nullable(),
    createdAt: timestampSchema,
});

export const resolutionBodySchema = z.strictObject({
    issue: lineIssueSchema,
    action: resolutionActionSchema,
    note: z.string().max(2000).nullable().optional(),
    productId: z.number().int().min(1).optional(),
});

export type LineResolution = z.infer<typeof lineResolutionSchema>;
export type ResolutionBody = z.infer<typeof resolutionBodySchema>;
