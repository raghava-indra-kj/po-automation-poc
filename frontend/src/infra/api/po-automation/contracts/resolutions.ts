import { z } from 'zod';
import { decimalSchema, timestampSchema } from './common';
import { productImageUrlSchema } from './products';

export const productSuggestionsSchema = z.strictObject({
    suggestions: z
        .array(
            z.strictObject({
                id: z.number().int().positive(),
                sku: z.string(),
                name: z.string(),
                imageUrl: productImageUrlSchema.nullable(),
                reason: z.string().min(1).max(300),
            }),
        )
        .max(3),
});

export const batchProductSuggestionsSchema = z.strictObject({
    lines: z
        .array(
            z.strictObject({
                lineNumber: z.number().int().positive(),
                sourceLineNumber: z.string().nullable(),
                productCode: z.string().nullable(),
                description: z.string().nullable(),
                issue: z.enum(['MISSING_CODE', 'NOT_SUPPLIED']),
                product: z
                    .strictObject({
                        id: z.number().int().positive(),
                        sku: z.string(),
                        name: z.string(),
                        imageUrl: productImageUrlSchema.nullable(),
                        reason: z.string(),
                    })
                    .nullable(),
            }),
        )
        .max(500),
});

export const productMatchApplySchema = z.strictObject({
    matches: z
        .array(
            z.strictObject({
                lineNumber: z.number().int().positive(),
                productId: z.number().int().positive(),
                expectedProductCode: z.string().nullable(),
                expectedDescription: z.string().nullable(),
                expectedProductSku: z.string().min(1),
                expectedProductName: z.string().min(1),
            }),
        )
        .min(1)
        .max(500),
});

export type BatchProductSuggestions = z.infer<typeof batchProductSuggestionsSchema>;
export type ProductMatchApply = z.infer<typeof productMatchApplySchema>;

export const lineIssueSchema = z.enum([
    'PRICE_MISMATCH',
    'MISSING_PO_PRICE',
    'NOT_SUPPLIED',
    'MISSING_CODE',
    'NOT_FULL_SHIPPERS',
    'BELOW_ONE_SHIPPER',
    'UNIT_MISMATCH',
    'MISSING_UNIT',
    'TAX_MISMATCH',
    'MISSING_PO_TAX',
]);
export const resolutionActionSchema = z.enum([
    'USE_OUR_PRICE',
    'MAP_PRODUCT',
    'REMOVE_LINE',
    'APPLY_ROUNDED_QTY',
    'ROUND_UP_TO_ONE_SHIPPER',
    'KEEP_AS_ORDERED',
    'CONFIRM_CONVERSION',
    'USE_OUR_TAX_RATE',
    'USE_OUR_UNIT',
    'CONVERT_TO_OUR_UNIT',
]);

export const unitConversionSchema = z.strictObject({
    productId: z.number().int().positive(),
    alternateUnit: z.string(),
    standardUnit: z.string(),
    factor: decimalSchema,
    sourceQuantity: decimalSchema,
    sourceUnitPrice: decimalSchema.nullable(),
    quantity: decimalSchema,
    unitPrice: decimalSchema.nullable(),
    requiresPriceBasisConfirmation: z.boolean(),
});

export type UnitConversion = z.infer<typeof unitConversionSchema>;

export const customerIssueSchema = z.enum(['NEW_CUSTOMER', 'NEW_ADDRESS']);
export const customerActionSchema = z.enum(['LINK_CUSTOMER', 'CREATE_CUSTOMER', 'LINK_ADDRESS', 'ADD_ADDRESS']);

export type LineIssue = z.infer<typeof lineIssueSchema>;
export type ResolutionAction = z.infer<typeof resolutionActionSchema>;
export type CustomerIssue = z.infer<typeof customerIssueSchema>;
export type CustomerAction = z.infer<typeof customerActionSchema>;

export const allowedCustomerActions: Record<CustomerIssue, CustomerAction[]> = {
    NEW_CUSTOMER: ['LINK_CUSTOMER', 'CREATE_CUSTOMER'],
    NEW_ADDRESS: ['LINK_ADDRESS', 'ADD_ADDRESS'],
};

/** Which actions resolve which issue, matching the backend rules. */
export const allowedActions: Record<LineIssue, ResolutionAction[]> = {
    PRICE_MISMATCH: ['USE_OUR_PRICE', 'REMOVE_LINE'],
    MISSING_PO_PRICE: ['USE_OUR_PRICE', 'REMOVE_LINE'],
    NOT_SUPPLIED: ['MAP_PRODUCT', 'REMOVE_LINE'],
    MISSING_CODE: ['MAP_PRODUCT', 'REMOVE_LINE'],
    NOT_FULL_SHIPPERS: ['APPLY_ROUNDED_QTY', 'KEEP_AS_ORDERED', 'REMOVE_LINE'],
    BELOW_ONE_SHIPPER: ['ROUND_UP_TO_ONE_SHIPPER', 'KEEP_AS_ORDERED', 'REMOVE_LINE'],
    UNIT_MISMATCH: ['CONFIRM_CONVERSION', 'CONVERT_TO_OUR_UNIT', 'REMOVE_LINE'],
    MISSING_UNIT: ['USE_OUR_UNIT', 'CONVERT_TO_OUR_UNIT', 'REMOVE_LINE'],
    TAX_MISMATCH: ['USE_OUR_TAX_RATE', 'REMOVE_LINE'],
    MISSING_PO_TAX: ['USE_OUR_TAX_RATE', 'REMOVE_LINE'],
};

/** One recorded reviewer action; `lineNumber` is null for request-level issues such as a new customer. */
export const lineResolutionSchema = z.strictObject({
    id: z.number().int(),
    lineNumber: z.number().int().min(1).nullable(),
    issue: z.union([lineIssueSchema, customerIssueSchema]),
    action: z.union([resolutionActionSchema, customerActionSchema]),
    field: z
        .enum(['unit_price', 'quantity', 'product_code', 'tax_rate', 'uom', 'customer', 'ship_to_address'])
        .nullable(),
    oldValue: z.string().nullable(),
    newValue: z.string().nullable(),
    note: z.string().nullable(),
    unitConversion: unitConversionSchema.nullable().optional(),
    createdAt: timestampSchema,
});

export const resolutionBodySchema = z.strictObject({
    issue: lineIssueSchema,
    action: resolutionActionSchema,
    note: z.string().max(2000).nullable().optional(),
    productId: z.number().int().min(1).optional(),
    conversion: unitConversionSchema.optional(),
    priceBasisConfirmed: z.literal(true).optional(),
    targetUnit: z.string().min(1).max(40).optional(),
    targetQuantity: z.string().optional(),
});

export const customerResolutionBodySchema = z.strictObject({
    issue: customerIssueSchema,
    action: customerActionSchema,
    customerId: z.number().int().min(1).optional(),
    addressId: z.number().int().min(1).optional(),
});

export type LineResolution = z.infer<typeof lineResolutionSchema>;
export type ResolutionBody = z.infer<typeof resolutionBodySchema>;
export type CustomerResolutionBody = z.infer<typeof customerResolutionBodySchema>;
