import { z } from 'zod';
import { dateSchema, decimalSchema, timestampSchema } from './common';
import { MAX_SHIPPER_SIZE, productImageUrlSchema } from './products';

const idSchema = z.number().int().positive();
const packingPolicySchema = z.enum(['FULL_SHIPPERS', 'PARTIAL_ALLOWED']);
const shipperSizeSchema = idSchema.max(MAX_SHIPPER_SIZE);
const revisionSchema = idSchema.max(4_294_967_295);

const acceptedPlanningLineSchema = z.strictObject({
    id: idSchema,
    lineNumber: idSchema,
    productId: idSchema,
    productImageUrl: productImageUrlSchema.nullable(),
    productCode: z.string().nullable(),
    description: z.string(),
    quantity: decimalSchema,
    uom: z.string().nullable(),
    planningUom: z.string().nullable(),
    shipperSizeSnapshot: shipperSizeSchema.nullable(),
    packingPolicy: packingPolicySchema.nullable(),
});

const allocationInputSchema = z.strictObject({ purchaseOrderItemId: idSchema, quantity: decimalSchema });

const deliveryInputSchema = z.strictObject({
    plannedDeliveryDate: dateSchema.nullable().optional(),
    notes: z.string().max(10_000).nullable().optional(),
    items: z.array(allocationInputSchema).max(500),
});

export const deliveryPlanInputSchema = z.strictObject({
    revision: revisionSchema.nullable().optional(),
    splitReason: z.string().max(10_000).nullable().optional(),
    deliveries: z.array(deliveryInputSchema),
});

const deliveryDetailsSchema = z.strictObject({
    id: idSchema,
    sequenceNo: idSchema,
    plannedDeliveryDate: dateSchema.nullable(),
    notes: z.string().nullable(),
    items: z.array(allocationInputSchema.extend({ id: idSchema })),
});

const savedDeliveryPlanSchema = z.strictObject({
    id: idSchema,
    status: z.enum(['DRAFT', 'CONFIRMED']),
    revision: revisionSchema,
    splitReason: z.string().nullable(),
    confirmedAt: timestampSchema.nullable(),
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
    deliveries: z.array(deliveryDetailsSchema),
});

export const deliveryPlanningDetailsSchema = z.strictObject({
    orderId: idSchema,
    poNumber: z.string(),
    buyerName: z.string(),
    shipToName: z.string().nullable(),
    shipToAddress: z.string().nullable(),
    requestedDeliveryDate: dateSchema.nullable(),
    lines: z.array(acceptedPlanningLineSchema),
    plan: savedDeliveryPlanSchema.nullable(),
});

const suggestionReference = { orderId: idSchema, baseRevision: revisionSchema.nullable() };

export const deliveryPlanSuggestionSchema = z.discriminatedUnion('status', [
    z.strictObject({
        ...suggestionReference,
        status: z.literal('ready'),
        splitReason: z.string().max(10_000).nullable(),
        deliveries: z
            .array(
                deliveryInputSchema.extend({
                    plannedDeliveryDate: dateSchema,
                    items: z.array(allocationInputSchema).min(1).max(500),
                }),
            )
            .min(1)
            .max(500),
    }),
    z.strictObject({
        ...suggestionReference,
        status: z.literal('needs_clarification'),
        issues: z
            .array(
                z.strictObject({
                    question: z.string().min(1).max(500),
                    options: z.array(z.string().min(1).max(200)).max(3),
                }),
            )
            .min(1)
            .max(10),
    }),
]);

/** What the reviewer answered to a question the planner asked, sent with the next attempt. */
export type ReviewerAnswer = { question: string; answer: string };

export type PackingPolicy = z.infer<typeof packingPolicySchema>;
export type AcceptedPlanningLine = z.infer<typeof acceptedPlanningLineSchema>;
export type DeliveryPlanInput = z.input<typeof deliveryPlanInputSchema>;
export type DeliveryPlanningDetails = z.infer<typeof deliveryPlanningDetailsSchema>;
export type DeliveryPlanSuggestion = z.infer<typeof deliveryPlanSuggestionSchema>;
