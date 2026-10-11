import { z } from 'zod';
import {
    documentSourceSchema,
    processingStatusSchema,
    requestReferenceSchema,
    requestStatusSchema,
    timestampSchema,
} from './common';

export const uploadResponseSchema = z.strictObject({
    documentId: z.number().int(),
    identificationJobId: z.number().int(),
    status: processingStatusSchema,
    receivedAt: timestampSchema,
});

export const documentStatusSchema = z.strictObject({
    documentId: z.number().int(),
    source: documentSourceSchema,
    originalFilename: z.string().nullable(),
    mimeType: z.string().nullable(),
    classification: z.enum(['PO', 'NOT_PO']).nullable(),
    identificationJobId: z.number().int().nullable(),
    status: z.union([processingStatusSchema, z.literal('NOT_SCHEDULED')]),
    attemptCount: z.number().int(),
    lastErrorCode: z.string().nullable(),
    lastErrorMessage: z.string().nullable(),
    requestId: z.number().int().nullable(),
    requestReference: requestReferenceSchema.nullable(),
    receivedAt: timestampSchema,
    extractionJobId: z.number().int().nullable(),
    extractionStatus: processingStatusSchema.nullable(),
    requestStatus: requestStatusSchema.nullable(),
    downloadJobId: z.number().int().nullable(),
    downloadStatus: processingStatusSchema.nullable(),
});

export type DocumentStatus = z.infer<typeof documentStatusSchema>;
export type UploadResponse = z.infer<typeof uploadResponseSchema>;
