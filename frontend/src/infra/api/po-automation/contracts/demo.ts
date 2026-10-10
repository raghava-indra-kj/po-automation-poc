import { z } from 'zod';

export const resetScopeSchema = z.enum(['gmail', 'all']);
export const resetCommandSchema = z.strictObject({ scope: resetScopeSchema, confirmation: z.literal('RESET') });

export const resetResponseSchema = z.strictObject({
    scope: resetScopeSchema,
    deleted: z.strictObject({
        purchaseOrders: z.number().int(),
        poRequests: z.number().int(),
        sourceDocuments: z.number().int(),
        gmailMessages: z.number().int(),
        gmailSyncRuns: z.number().int(),
        processingJobs: z.number().int(),
        processingAttempts: z.number().int(),
    }),
    filesDeleted: z.number().int(),
    fileCleanupFailures: z.number().int(),
});

export type ResetScope = z.infer<typeof resetScopeSchema>;
export type ResetResponse = z.infer<typeof resetResponseSchema>;
