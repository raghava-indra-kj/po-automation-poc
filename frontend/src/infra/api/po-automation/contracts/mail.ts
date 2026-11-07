import { z } from 'zod';

const mailSyncSummarySchema = z.strictObject({
    runId: z.number().int(),
    status: z.enum(['RUNNING', 'SUCCEEDED', 'FAILED']),
    messagesDiscovered: z.number().int(),
    newMessages: z.number().int(),
    finishedAt: z.string().nullable(),
    errorCode: z.string().nullable(),
    errorMessage: z.string().nullable(),
});

/** The mailbox is set in the backend .env; the status only says which settings are still missing. */
export const mailStatusSchema = z.strictObject({
    configured: z.boolean(),
    address: z.string().nullable(),
    folder: z.string(),
    missingSettings: z.array(z.string()),
    lastSync: mailSyncSummarySchema.nullable(),
});

export const mailSyncResponseSchema = mailSyncSummarySchema;

export type MailStatus = z.infer<typeof mailStatusSchema>;
export type MailSyncResponse = z.infer<typeof mailSyncResponseSchema>;
