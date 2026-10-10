import { z } from 'zod';
import { pageParamsSchema, processingStageSchema, processingStatusSchema, timestampSchema } from './common';

export const processingQuerySchema = pageParamsSchema.extend({ status: z.enum(['FAILED', 'RETRY_WAIT']).optional() });

export const processingIssueSchema = z.strictObject({
    jobId: z.number().int(),
    stage: processingStageSchema,
    status: processingStatusSchema,
    gmailMessageId: z.number().int().nullable(),
    sourceDocumentId: z.number().int().nullable(),
    attemptCount: z.number().int(),
    maxAttempts: z.number().int(),
    nextAttemptAt: timestampSchema,
    lastErrorCode: z.string().nullable(),
    lastErrorMessage: z.string().nullable(),
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
});

export const processingPageSchema = z.strictObject({
    items: z.array(processingIssueSchema),
    page: z.number().int(),
    pageSize: z.number().int(),
    total: z.number().int(),
});

export const attemptSchema = z.strictObject({
    id: z.number().int(),
    attemptNumber: z.number().int(),
    status: z.enum(['RUNNING', 'SUCCEEDED', 'FAILED']),
    startedAt: timestampSchema,
    finishedAt: timestampSchema.nullable(),
    errorCode: z.string().nullable(),
    errorMessage: z.string().nullable(),
    isRetryable: z.boolean(),
    httpStatus: z.number().int().nullable(),
    provider: z.string().nullable(),
    model: z.string().nullable(),
    providerRequestId: z.string().nullable(),
    durationMs: z.number().int().nullable(),
});

export const processingJobSchema = processingIssueSchema.extend({
    leaseExpiresAt: timestampSchema.nullable(),
    completedAt: timestampSchema.nullable(),
    attempts: z.array(attemptSchema),
});

export type ProcessingIssue = z.infer<typeof processingIssueSchema>;
export type ProcessingIssuePage = z.infer<typeof processingPageSchema>;
export type ProcessingJob = z.infer<typeof processingJobSchema>;
export type ProcessingQuery = z.infer<typeof processingQuerySchema>;
