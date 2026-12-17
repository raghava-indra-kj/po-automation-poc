import { z } from 'zod';
import { APP_CURRENCY } from '@/core/formatting/currency';

export const currencySchema = z.literal(APP_CURRENCY);
export const requestReferenceSchema = z.string().regex(/^REQ-[2-9A-HJ-NP-Z]{12}$/);

/** The FastAPI contracts serialize dates as ISO strings and Decimal values as strings. */
export const dateSchema = z.iso.date();
export const timestampSchema = z.iso.datetime({ offset: true });
export const decimalSchema = z.string().regex(/^-?\d+(?:\.\d+)?$/, 'Expected a decimal string.');
export const sortDirectionSchema = z.enum(['asc', 'desc']);
export const nullableDecimalSchema = decimalSchema.nullable();

export const documentSourceSchema = z.enum(['EMAIL', 'UPLOAD', 'CONTACT_FORM']);
export const requestStatusSchema = z.enum(['PROCESSING', 'PENDING_REVIEW', 'ACCEPTED', 'REJECTED', 'FAILED']);
export const processingStageSchema = z.enum([
    'FETCH_MESSAGE',
    'DOWNLOAD',
    'IDENTIFY',
    'EXTRACT',
    'EMAIL_RECEIVED',
    'EMAIL_DISCREPANCY',
    'EMAIL_DECISION',
]);
export const processingStatusSchema = z.enum(['PENDING', 'RUNNING', 'RETRY_WAIT', 'SUCCEEDED', 'FAILED']);

export type DocumentSource = z.infer<typeof documentSourceSchema>;
export type RequestStatus = z.infer<typeof requestStatusSchema>;
export type ProcessingStatus = z.infer<typeof processingStatusSchema>;
export type ProcessingStage = z.infer<typeof processingStageSchema>;

/** Server pagination is 1-based. */
export const pageParamsSchema = z.strictObject({
    page: z.number().int().min(1).optional(),
    pageSize: z.number().int().min(1).max(100).optional(),
});

export const partySchema = z.strictObject({
    name: z.string().nullable(),
    address: z.string().nullable(),
    gstin: z.string().nullable(),
});

export const destinationSchema = z.strictObject({ name: z.string().nullable(), address: z.string().nullable() });

/** Calculated by the server from the lines: each line's amount and its own tax rate. */
export const totalsSchema = z.strictObject({
    subtotal: nullableDecimalSchema,
    taxAmount: nullableDecimalSchema,
    grandTotal: nullableDecimalSchema,
});

export const poItemSchema = z.strictObject({
    lineNumber: z.number().int().min(1),
    sourceLineNumber: z.string().nullable().optional(),
    notes: z.string().nullable().optional(),
    productCode: z.string().nullable(),
    description: z.string().nullable(),
    hsnCode: z.string().nullable(),
    quantity: nullableDecimalSchema,
    uom: z.string().nullable(),
    unitPrice: nullableDecimalSchema,
    taxRate: nullableDecimalSchema,
    /** Quantity times unit price, calculated by the server. */
    lineAmount: nullableDecimalSchema,
});

export const extractedPOSchema = z.strictObject({
    poNumber: z.string().nullable(),
    poDate: dateSchema.nullable(),
    currency: currencySchema,
    buyer: partySchema,
    supplier: partySchema,
    billTo: destinationSchema,
    shipTo: destinationSchema,
    items: z.array(poItemSchema),
    totals: totalsSchema,
    requestedDeliveryDate: dateSchema.nullable(),
    deliveryInstructions: z.string().nullable(),
    paymentTerms: z.string().nullable(),
    notes: z.string().nullable(),
});

export type ExtractedPO = z.infer<typeof extractedPOSchema>;
export type POItem = z.infer<typeof poItemSchema>;
