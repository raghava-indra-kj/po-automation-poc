import { z } from 'zod';
import { contactDetailsSchema } from './contact';
import { poListFilterShape, refinePOListFilters } from './list-filters';
import { customerAddressSchema, customerLinkSchema } from './customers';
import { lineResolutionSchema } from './resolutions';
import { productImageUrlSchema } from './products';
import {
    currencySchema,
    dateSchema,
    decimalSchema,
    extractedPOSchema,
    pageParamsSchema,
    timestampSchema,
    sortDirectionSchema,
    requestReferenceSchema,
} from './common';

export const orderSortColumnSchema = z.enum([
    'poNumber',
    'buyerName',
    'supplierName',
    'poDate',
    'createdAt',
    'requestedDeliveryDate',
    'itemCount',
    'grandTotal',
]);
export const ordersQuerySchema = pageParamsSchema
    .extend({
        ...poListFilterShape,
        search: z.string().max(200).optional(),
        sortBy: orderSortColumnSchema.optional(),
        sortDirection: sortDirectionSchema.optional(),
    })
    .superRefine(refinePOListFilters);

const orderDeliveryPlanSummarySchema = z.strictObject({
    status: z.enum(['DRAFT', 'CONFIRMED']),
    deliveryCount: z.number().int().nonnegative(),
});

export const orderSummarySchema = z.strictObject({
    id: z.number().int(),
    sourceRequestId: z.number().int(),
    poNumber: z.string(),
    poDate: dateSchema,
    buyerName: z.string(),
    supplierName: z.string(),
    grandTotal: decimalSchema.nullable(),
    currency: currencySchema,
    acceptedAt: timestampSchema,
    createdAt: timestampSchema.nullable().default(null),
    itemCount: z.number().int(),
    requestedDeliveryDate: dateSchema.nullable().default(null),
    paymentTerms: z.string().nullable().default(null),
    shipToName: z.string().nullable().default(null),
    deliveryPlan: orderDeliveryPlanSummarySchema.nullable().default(null),
});

export const orderListSchema = z.strictObject({
    items: z.array(orderSummarySchema),
    page: z.number().int(),
    pageSize: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
});

export const orderDetailsSchema = z.strictObject({
    contactSubmission: contactDetailsSchema.nullable(),
    id: z.number().int(),
    sourceRequestId: z.number().int(),
    sourceRequestReference: requestReferenceSchema,
    po: extractedPOSchema,
    /** Image address of each line's product, by line number; lines without an image are absent. */
    productImages: z.record(z.string(), productImageUrlSchema),
    acceptedAt: timestampSchema,
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
    resolutions: z.array(lineResolutionSchema),
    customer: customerLinkSchema.nullable(),
    shipToAddress: customerAddressSchema.nullable(),
    deliveryPlan: orderDeliveryPlanSummarySchema.nullable().default(null),
});

export type OrdersQuery = z.infer<typeof ordersQuerySchema>;
export type OrderDetails = z.infer<typeof orderDetailsSchema>;
export type OrderList = z.infer<typeof orderListSchema>;
export type OrderDeliveryPlanSummary = z.infer<typeof orderDeliveryPlanSummarySchema>;
