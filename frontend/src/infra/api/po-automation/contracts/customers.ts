import { z } from 'zod';
import { pageParamsSchema, timestampSchema } from './common';

export const MAX_CUSTOMER_ADDRESSES = 50;

export const customersQuerySchema = pageParamsSchema.extend({ search: z.string().max(200).optional() });

export const customerAddressSchema = z.strictObject({
    id: z.number().int(),
    name: z.string().nullable(),
    address: z.string(),
    city: z.string().nullable(),
    region: z.string().nullable(),
    postalCode: z.string().nullable(),
    isDefault: z.boolean(),
});

export const customerSummarySchema = z.strictObject({
    id: z.number().int(),
    name: z.string(),
    gstin: z.string().nullable(),
    contactEmail: z.string().nullable(),
    addressCount: z.number().int().min(0),
    updatedAt: timestampSchema,
});

export const customerListSchema = z.strictObject({
    items: z.array(customerSummarySchema),
    page: z.number().int(),
    pageSize: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
});

export const customerDetailsSchema = z.strictObject({
    id: z.number().int(),
    name: z.string(),
    gstin: z.string().nullable(),
    contactEmail: z.string().nullable(),
    addresses: z.array(customerAddressSchema),
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
});

/** The customer a request or purchase order is linked to. */
export const customerLinkSchema = z.strictObject({
    id: z.number().int(),
    name: z.string(),
    gstin: z.string().nullable(),
});

/** A full customer with its complete address list; an address with an id updates it, without one adds it. */
export const customerInputSchema = z.strictObject({
    name: z.string().trim().min(1).max(255),
    gstin: z.string().max(20).nullable(),
    contactEmail: z.string().max(320).nullable(),
    addresses: z
        .array(
            z.strictObject({
                id: z.number().int().min(1).optional(),
                name: z.string().max(255).nullable(),
                address: z.string().trim().min(1).max(2000),
                city: z.string().max(100).nullable(),
                region: z.string().max(100).nullable(),
                postalCode: z.string().max(20).nullable(),
                isDefault: z.boolean(),
            }),
        )
        .max(MAX_CUSTOMER_ADDRESSES),
});

export type CustomersQuery = z.infer<typeof customersQuerySchema>;
export type CustomerAddress = z.infer<typeof customerAddressSchema>;
export type CustomerSummary = z.infer<typeof customerSummarySchema>;
export type CustomerList = z.infer<typeof customerListSchema>;
export type CustomerDetails = z.infer<typeof customerDetailsSchema>;
export type CustomerLink = z.infer<typeof customerLinkSchema>;
export type CustomerInput = z.infer<typeof customerInputSchema>;
