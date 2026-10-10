import { poApiUrl, requestPOApi } from './client';
import { disconnectResponseSchema, gmailStatusSchema, syncResponseSchema } from './contracts/gmail';

export function getGmailStatus() {
    return requestPOApi({ method: 'GET', url: '/gmail/status' }, gmailStatusSchema);
}

/** Google OAuth requires a top-level browser navigation for the HttpOnly state cookie. */
export function gmailConnectUrl(): string {
    return poApiUrl('/gmail/connect');
}

export function disconnectGmail() {
    return requestPOApi({ method: 'DELETE', url: '/gmail/connection' }, disconnectResponseSchema);
}

export function syncGmail() {
    // Gmail discovery may fetch several pages and retry transient API failures.
    return requestPOApi({ method: 'POST', url: '/gmail/sync', timeout: 120_000 }, syncResponseSchema);
}
