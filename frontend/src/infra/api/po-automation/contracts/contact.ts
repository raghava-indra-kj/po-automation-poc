import { z } from 'zod';
import { requestReferenceSchema, timestampSchema } from './common';

export const contactChoiceKeys = [
    'department',
    'jobTitle',
    'organisationSize',
    'industry',
    'marketSegment',
    'productCategory',
    'product',
] as const;
export const contactChoiceKeySchema = z.enum(contactChoiceKeys);
export const contactOptionsSchema = z.strictObject({
    version: z.string().max(32),
    privacyVersion: z.string().max(32),
    privacyText: z.string().min(1).max(1000),
    country: z.literal('IN'),
    supplierName: z.string().min(1).max(255),
    maxUploadBytes: z.number().int().positive(),
    available: z.boolean(),
    groups: z.array(
        z.strictObject({
            key: contactChoiceKeySchema,
            label: z.string(),
            parentKey: contactChoiceKeySchema.nullable(),
            options: z.array(
                z.strictObject({
                    value: z.string().regex(/^[a-f0-9]{12}$/),
                    label: z.string().min(1),
                    parentValue: z.string().nullable(),
                }),
            ),
        }),
    ),
});
export const contactReceiptSchema = z.strictObject({
    requestReference: requestReferenceSchema,
    receivedAt: timestampSchema,
    status: z.literal('RECEIVED'),
});
export const contactDetailsSchema = z.strictObject({
    firstName: z.string(),
    lastName: z.string(),
    businessEmail: z.string(),
    phone: z.string(),
    companyName: z.string(),
    streetAddress: z.string().nullable(),
    city: z.string().nullable(),
    postcode: z.string().nullable(),
    country: z.string(),
    department: z.string().nullable(),
    jobTitle: z.string().nullable(),
    organisationSize: z.string().nullable(),
    industry: z.string().nullable(),
    marketSegment: z.string().nullable(),
    productCategory: z.string().nullable(),
    product: z.string().nullable(),
    quantity: z.string().nullable(),
    message: z.string().nullable(),
    submittedAt: timestampSchema,
});
export const contactCoreSchema = z.object({
    firstName: z.string().trim().min(1, 'Enter your first name.').max(100),
    lastName: z.string().trim().min(1, 'Enter your last name.').max(100),
    businessEmail: z
        .string()
        .trim()
        .regex(/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/, 'Enter a valid email address.')
        .max(320),
    phone: z
        .string()
        .trim()
        .max(32)
        .refine(
            (value) =>
                /^\+?[0-9() .-]+$/.test(value) &&
                value.replace(/\D/g, '').length >= 6 &&
                value.replace(/\D/g, '').length <= 15,
            'Enter a valid phone number.',
        ),
    companyName: z.string().trim().min(1, 'Enter your company name.').max(255),
    privacyAccepted: z.boolean().refine((value) => value, 'Please acknowledge how your details will be used.'),
});
export type ContactOptions = z.infer<typeof contactOptionsSchema>;
export type ContactDetails = z.infer<typeof contactDetailsSchema>;
export type ContactReceipt = z.infer<typeof contactReceiptSchema>;
export type ContactChoiceKey = z.infer<typeof contactChoiceKeySchema>;
export type ContactFormValues = z.infer<typeof contactCoreSchema> &
    Partial<
        Record<
            ContactChoiceKey | 'streetAddress' | 'city' | 'postcode' | 'customProduct' | 'quantity' | 'message',
            string
        >
    >;
