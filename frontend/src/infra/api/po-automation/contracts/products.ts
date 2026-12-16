import { z } from 'zod';
import { decimalSchema, pageParamsSchema, timestampSchema } from './common';

/** MySQL INT UNSIGNED, matching the backend contract. */
export const MAX_SHIPPER_SIZE = 4_294_967_295;
export const MAX_DISCOUNT_SLABS = 50;
export const MAX_UNIT_CONVERSIONS = 50;

export const productsQuerySchema = pageParamsSchema.extend({ search: z.string().max(200).optional() });

export const discountSlabSchema = z.strictObject({
    id: z.number().int(),
    minQuantity: decimalSchema,
    maxQuantity: decimalSchema.nullable(),
    discountPct: decimalSchema,
});

const unitConversionSchema = z.strictObject({ alternateUnit: z.string().trim().min(1).max(40), factor: decimalSchema });

export const productImageUrlSchema = z.union([
    z.string().regex(/^\/api\/v1\/products\/\d+\/image\?v=[0-9a-f]{32}\.png$/),
    z.url({ protocol: /^https$/ }).max(2048),
]);

export const productSummarySchema = z.strictObject({
    imageUrl: productImageUrlSchema.nullable().optional(),
    id: z.number().int(),
    sku: z.string(),
    name: z.string(),
    uom: z.string(),
    shipperSize: z.number().int().min(1),
    listPrice: decimalSchema,
    taxRate: decimalSchema,
    updatedAt: timestampSchema,
});

export const productListSchema = z.strictObject({
    items: z.array(productSummarySchema),
    page: z.number().int(),
    pageSize: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
});

export const productDetailsSchema = productSummarySchema.extend({
    discountSlabs: z.array(discountSlabSchema),
    unitConversions: z.array(unitConversionSchema).default([]),
    createdAt: timestampSchema,
});

/** Saving replaces the slab list and any supplied conversion list. */
export const productInputSchema = z.strictObject({
    sku: z.string().trim().min(1).max(100),
    name: z.string().trim().min(1).max(255),
    uom: z.string().trim().min(1).max(40),
    shipperSize: z.number().int().min(1).max(MAX_SHIPPER_SIZE),
    listPrice: decimalSchema,
    taxRate: decimalSchema,
    discountSlabs: z
        .array(
            z.strictObject({
                minQuantity: decimalSchema,
                maxQuantity: decimalSchema.nullable(),
                discountPct: decimalSchema,
            }),
        )
        .max(MAX_DISCOUNT_SLABS),
    unitConversions: z.array(unitConversionSchema).max(MAX_UNIT_CONVERSIONS).optional(),
});

export type ProductsQuery = z.infer<typeof productsQuerySchema>;
export type DiscountSlab = z.infer<typeof discountSlabSchema>;
export type ProductSummary = z.infer<typeof productSummarySchema>;
export type ProductList = z.infer<typeof productListSchema>;
export type ProductDetails = z.infer<typeof productDetailsSchema>;
export type ProductInput = z.infer<typeof productInputSchema>;
