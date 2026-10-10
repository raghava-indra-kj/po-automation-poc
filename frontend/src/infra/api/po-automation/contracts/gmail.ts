import { z } from 'zod';

const syncSummarySchema = z.strictObject({
    runId: z.number().int(),
    status: z.enum(['RUNNING', 'SUCCEEDED', 'PARTIAL', 'FAILED']),
    pagesFetched: z.number().int(),
    messagesDiscovered: z.number().int(),
    newMessages: z.number().int(),
    errorCode: z.string().nullable(),
    errorMessage: z.string().nullable(),
});

const connectionSchema = z.strictObject({
    id: z.number().int(),
    email: z.string(),
    status: z.enum(['CONNECTED', 'DISCONNECTED', 'REAUTH_REQUIRED']),
});

export const gmailStatusSchema = z.strictObject({
    connected: z.boolean(),
    connection: connectionSchema.nullable(),
    lastSync: syncSummarySchema.nullable(),
});

export const syncResponseSchema = syncSummarySchema;
export const disconnectResponseSchema = z.strictObject({ disconnected: z.boolean() });

export type GmailStatus = z.infer<typeof gmailStatusSchema>;
export type GmailSyncResponse = z.infer<typeof syncResponseSchema>;
