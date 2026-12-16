import { z } from 'zod';
import { decimalSchema, timestampSchema } from './common';
import { lineIssueSchema, unitConversionSchema } from './resolutions';

export const productMatchStatusSchema = z.enum(['MATCHED', 'NOT_SUPPLIED', 'MISSING_CODE']);
export const priceStatusSchema = z.enum(['MATCH', 'MISMATCH', 'MISSING_PO_PRICE', 'NOT_CHECKED']);
export const quantityStatusSchema = z.enum(['FULL_SHIPPERS', 'NOT_FULL_SHIPPERS', 'BELOW_ONE_SHIPPER', 'NOT_CHECKED']);
export const unitStatusSchema = z.enum(['MATCH', 'MISMATCH', 'MISSING', 'NOT_CHECKED']);
export const taxStatusSchema = z.enum(['MATCH', 'MISMATCH', 'MISSING_PO_TAX', 'NOT_CHECKED']);

/** Result of comparing one saved request line with the product master. */
export const lineCheckSchema = z.strictObject({
    lineNumber: z.number().int().min(1),
    productId: z.number().int().nullable(),
    productName: z.string().nullable(),
    productMatchStatus: productMatchStatusSchema,
    listPrice: decimalSchema.nullable(),
    discountPct: decimalSchema.nullable(),
    expectedUnitPrice: decimalSchema.nullable(),
    priceStatus: priceStatusSchema,
    shipperSize: z.number().int().nullable(),
    suggestedQuantity: decimalSchema.nullable(),
    quantityStatus: quantityStatusSchema,
    /** The product's unit, read live; the line's own unit is on the line. */
    productUom: z.string().nullable(),
    unitStatus: unitStatusSchema,
    /** The product's tax rate, compared with the line's own rate. */
    expectedTaxRate: decimalSchema.nullable(),
    taxStatus: taxStatusSchema,
    unitConversion: unitConversionSchema.nullable().optional(),
    unitConversionProblem: z
        .enum(['MISSING_UNIT', 'MISSING_RULE', 'MISSING_QUANTITY', 'PRICE_BASIS_UNCLEAR', 'UNSUPPORTED_PRECISION'])
        .nullable()
        .optional(),
    issues: z.array(lineIssueSchema),
    /** Issues the reviewer kept as sent; valid while the kept value is still on the line. */
    keptIssues: z.array(lineIssueSchema),
    checkedAt: timestampSchema,
});

export type LineCheck = z.infer<typeof lineCheckSchema>;
