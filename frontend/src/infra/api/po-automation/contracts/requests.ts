import { z } from 'zod';
import { contactDetailsSchema } from './contact';
import { lineCheckSchema } from './line-checks';
import { customerAddressSchema, customerLinkSchema } from './customers';
import { customerIssueSchema, lineResolutionSchema } from './resolutions';
import { poListFilterShape, refinePOListFilters } from './list-filters';
import { productImageUrlSchema } from './products';
import {
    currencySchema,
    dateSchema,
    decimalSchema,
    destinationSchema,
    documentSourceSchema,
    extractedPOSchema,
    pageParamsSchema,
    partySchema,
    processingStatusSchema,
    requestStatusSchema,
    requestReferenceSchema,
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
export const requestsQuerySchema = pageParamsSchema
    .extend({
        ...poListFilterShape,
        status: requestStatusSchema.optional(),
        source: documentSourceSchema.optional(),
        search: z.string().max(200).optional(),
        sortBy: requestSortColumnSchema.optional(),
        sortDirection: sortDirectionSchema.optional(),
    })
    .superRefine(refinePOListFilters);

export const requestSummarySchema = z.strictObject({
    id: z.number().int(),
    reference: requestReferenceSchema,
    poNumber: z.string().nullable(),
    poDate: dateSchema.nullable(),
    requestedDeliveryDate: dateSchema.nullable().optional(),
    buyerName: z.string().nullable(),
    supplierName: z.string().nullable(),
    grandTotal: decimalSchema.nullable(),
    currency: currencySchema,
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
    contactSubmission: contactDetailsSchema.nullable(),
    id: z.number().int(),
    reference: requestReferenceSchema,
    status: requestStatusSchema,
    document: requestDocumentSchema,
    senderEmail: z.string().nullable(),
    emailSubject: z.string().nullable(),
    po: extractedPOSchema,
    /** Image address of each line's matched product, by line number; lines without an image are absent. */
    productImages: z.record(z.string(), productImageUrlSchema),
    extractionWarnings: z.array(z.strictObject({ code: z.string(), field: z.string(), message: z.string() })),
    lineChecks: z.array(lineCheckSchema),
    resolutions: z.array(lineResolutionSchema),
    customer: customerLinkSchema.nullable(),
    shipToAddress: customerAddressSchema.nullable(),
    customerIssues: z.array(customerIssueSchema),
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
        address: z.string().max(500).nullable(),
        gstin: z.string().max(20).nullable(),
    })
    .partial();
const destinationPatchSchema = destinationSchema
    .extend({ name: z.string().max(255).nullable(), address: z.string().max(500).nullable() })
    .partial();
/** Mirror the API's decimal precision, ignoring insignificant trailing zeroes. */
function reviewDecimal(places: number, digits = 18) {
    return decimalSchema
        .superRefine((value, context) => {
            if (!/^-?\d+(?:\.\d+)?$/.test(value)) return;
            const [integer, fraction = ''] = value.replace(/^-/, '').split('.');
            if (fraction.replace(/0+$/, '').length > places) {
                context.addIssue({ code: 'custom', message: `decimal_places:${places}` });
            }
            if (integer.replace(/^0+/, '').length > digits - places) {
                context.addIssue({ code: 'custom', message: 'number_too_large' });
            }
        })
        .nullable();
}
const totalsPatchSchema = totalsSchema
    .extend({
        subtotal: reviewDecimal(2),
        discountAmount: reviewDecimal(2),
        taxRate: reviewDecimal(4, 7),
        taxAmount: reviewDecimal(2),
        grandTotal: reviewDecimal(2),
    })
    .partial();
const itemPatchSchema = z.strictObject({
    lineNumber: z.number().int().min(1),
    productCode: z.string().max(100).nullable().optional(),
    description: z.string().max(10000).nullable().optional(),
    hsnCode: z.string().max(20).nullable().optional(),
    quantity: reviewDecimal(3).optional(),
    uom: z.string().max(40).nullable().optional(),
    packSize: z.string().max(100).nullable().optional(),
    unitPrice: reviewDecimal(4).optional(),
    taxRate: reviewDecimal(4, 7).optional(),
    lineAmount: reviewDecimal(2).optional(),
});

export const reviewPatchSchema = z.strictObject({
    poNumber: z.string().max(100).nullable().optional(),
    poDate: dateSchema.nullable().optional(),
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

export const acceptBodySchema = z.strictObject({ allowDuplicate: z.boolean().optional() });

export const duplicateOrderSchema = z.strictObject({
    id: z.number().int().positive().refine(Number.isSafeInteger),
    poNumber: z.string().min(1).max(100),
    customerName: z.string().min(1).max(255),
    acceptedAt: timestampSchema,
});

export const duplicateCheckBodySchema = z.strictObject({
    customerName: z.string().trim().max(255),
    poNumber: z.string().trim().max(100),
});
export const duplicateCheckResultSchema = z.strictObject({ existingOrder: duplicateOrderSchema.nullable() });

export const duplicateAcceptanceProblemSchema = z.object({
    status: z.literal(409),
    code: z.literal('orders.duplicate_po'),
    data: duplicateOrderSchema,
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
export type AcceptBody = z.infer<typeof acceptBodySchema>;
export type DuplicateOrder = z.infer<typeof duplicateOrderSchema>;
export type DuplicateCheckBody = z.infer<typeof duplicateCheckBodySchema>;
