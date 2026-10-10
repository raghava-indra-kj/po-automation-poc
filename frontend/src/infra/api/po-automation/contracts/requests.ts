import { z } from 'zod';
import {
    dateSchema,
    decimalSchema,
    destinationSchema,
    documentSourceSchema,
    extractedPOSchema,
    pageParamsSchema,
    partySchema,
    processingStatusSchema,
    requestStatusSchema,
    timestampSchema,
    totalsSchema,
    sortDirectionSchema,
} from './common';

export const requestSortColumnSchema = z.enum([
    'poNumber',
    'buyerName',
    'supplierName',
    'source',
    'receivedAt',
    'requestedDeliveryDate',
    'poDate',
    'grandTotal',
    'status',
]);
export const requestsQuerySchema = pageParamsSchema.extend({
    status: requestStatusSchema.optional(),
    source: documentSourceSchema.optional(),
    search: z.string().max(200).optional(),
    sortBy: requestSortColumnSchema.optional(),
    sortDirection: sortDirectionSchema.optional(),
});

export const requestSummarySchema = z.strictObject({
    id: z.number().int(),
    poNumber: z.string().nullable(),
    poDate: dateSchema.nullable(),
    requestedDeliveryDate: dateSchema.nullable().optional(),
    buyerName: z.string().nullable(),
    supplierName: z.string().nullable(),
    grandTotal: decimalSchema.nullable(),
    currency: z.string().nullable(),
    status: requestStatusSchema,
    source: documentSourceSchema,
    documentId: z.number().int(),
    originalFilename: z.string().nullable(),
    receivedAt: timestampSchema,
    createdAt: timestampSchema,
    itemCount: z.number().int(),
});

export const requestListSchema = z.strictObject({
    items: z.array(requestSummarySchema),
    page: z.number().int(),
    pageSize: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
});

const requestDocumentSchema = z.strictObject({
    id: z.number().int(),
    source: documentSourceSchema,
    originalFilename: z.string().nullable(),
    mimeType: z.string().nullable(),
    receivedAt: timestampSchema,
});

const extractionStatusSchema = z.strictObject({
    jobId: z.number().int(),
    status: processingStatusSchema,
    attemptCount: z.number().int(),
    lastErrorCode: z.string().nullable(),
    lastErrorMessage: z.string().nullable(),
});

export const requestDetailsSchema = z.strictObject({
    id: z.number().int(),
    status: requestStatusSchema,
    document: requestDocumentSchema,
    senderEmail: z.string().nullable(),
    emailSubject: z.string().nullable(),
    po: extractedPOSchema,
    extractionWarnings: z.array(z.strictObject({ code: z.string(), field: z.string(), message: z.string() })),
    extraction: extractionStatusSchema.nullable(),
    rejectionReason: z.string().nullable(),
    reviewedAt: timestampSchema.nullable(),
    purchaseOrderId: z.number().int().nullable(),
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
});

/** Draft fields are nullable, whereas section objects and an item-list replacement may not be null. */
const partyPatchSchema = partySchema
    .extend({
        name: z.string().max(255).nullable(),
        address: z.string().max(10000).nullable(),
        gstin: z.string().max(20).nullable(),
    })
    .partial();
const destinationPatchSchema = destinationSchema
    .extend({ name: z.string().max(255).nullable(), address: z.string().max(10000).nullable() })
    .partial();
const totalsPatchSchema = totalsSchema.partial();
const itemPatchSchema = z.strictObject({
    lineNumber: z.number().int().min(1),
    productCode: z.string().max(100).nullable().optional(),
    description: z.string().max(10000).nullable().optional(),
    hsnCode: z.string().max(20).nullable().optional(),
    quantity: decimalSchema.nullable().optional(),
    uom: z.string().max(40).nullable().optional(),
    packSize: z.string().max(100).nullable().optional(),
    unitPrice: decimalSchema.nullable().optional(),
    taxRate: decimalSchema.nullable().optional(),
    lineAmount: decimalSchema.nullable().optional(),
});

export const reviewPatchSchema = z.strictObject({
    poNumber: z.string().max(100).nullable().optional(),
    poDate: dateSchema.nullable().optional(),
    currency: z.string().max(3).nullable().optional(),
    buyer: partyPatchSchema.optional(),
    supplier: partyPatchSchema.optional(),
    billTo: destinationPatchSchema.optional(),
    shipTo: destinationPatchSchema.optional(),
    totals: totalsPatchSchema.optional(),
    items: z.array(itemPatchSchema).max(500).optional(),
    requestedDeliveryDate: dateSchema.nullable().optional(),
    deliveryInstructions: z.string().max(10000).nullable().optional(),
    paymentTerms: z.string().max(10000).nullable().optional(),
    notes: z.string().max(10000).nullable().optional(),
});

export const acceptResponseSchema = z.strictObject({
    requestId: z.number().int(),
    purchaseOrderId: z.number().int(),
    status: z.literal('ACCEPTED'),
    acceptedAt: timestampSchema,
});

export const rejectResponseSchema = z.strictObject({
    requestId: z.number().int(),
    status: z.literal('REJECTED'),
    rejectionReason: z.string(),
    reviewedAt: timestampSchema,
});

export type RequestsQuery = z.infer<typeof requestsQuerySchema>;
export type RequestSummary = z.infer<typeof requestSummarySchema>;
export type RequestList = z.infer<typeof requestListSchema>;
export type RequestDetails = z.infer<typeof requestDetailsSchema>;
export type ReviewPatch = z.infer<typeof reviewPatchSchema>;
