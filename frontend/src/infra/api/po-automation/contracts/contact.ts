import { z } from 'zod';
import { requestReferenceSchema, timestampSchema } from './common';

export const contactConfigSchema = z.strictObject({
    maxUploadBytes: z.number().int().positive(),
    available: z.boolean(),
});
export const contactReceiptSchema = z.strictObject({
    requestReference: requestReferenceSchema,
    receivedAt: timestampSchema,
    status: z.literal('RECEIVED'),
});
export const contactDetailsSchema = z.strictObject({
    firstName: z.string(),
    lastName: z.string(),
    email: z.string(),
    phone: z.string(),
    companyName: z.string(),
    message: z.string().nullable(),
    submittedAt: timestampSchema,
});
export const contactCoreSchema = z.object({
    firstName: z.string().trim().min(1, 'Enter your first name.').max(100),
    lastName: z.string().trim().min(1, 'Enter your last name.').max(100),
    email: z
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
});
export type ContactConfig = z.infer<typeof contactConfigSchema>;
export type ContactDetails = z.infer<typeof contactDetailsSchema>;
export type ContactReceipt = z.infer<typeof contactReceiptSchema>;
export type ContactFormValues = z.infer<typeof contactCoreSchema> & { message?: string };
