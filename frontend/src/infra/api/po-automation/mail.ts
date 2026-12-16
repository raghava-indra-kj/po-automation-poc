import { requestPOApi } from './client';
import { mailStatusSchema, mailSyncResponseSchema } from './contracts/mail';

export function getMailStatus() {
    return requestPOApi({ method: 'GET', url: '/mail/status' }, mailStatusSchema);
}

export function syncMail() {
    // A sync only lists new emails; a slow mail server can still take a while to answer.
    return requestPOApi({ method: 'POST', url: '/mail/sync', timeout: 120_000 }, mailSyncResponseSchema);
}
