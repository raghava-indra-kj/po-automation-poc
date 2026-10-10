import { describe, expect, it } from 'vitest';
import type { GmailStatus, GmailSyncResponse } from '@/infra/api/po-automation/contracts/gmail';
import { gmailConnectionView, gmailSyncOutcome } from './gmail-presentation';

const status: GmailStatus = {
    connected: true,
    connection: { id: 1, email: 'orders@example.com', status: 'CONNECTED' },
    lastSync: null,
};

function run(value: GmailSyncResponse['status']): GmailSyncResponse {
    return {
        runId: 8,
        status: value,
        pagesFetched: 1,
        messagesDiscovered: 10,
        newMessages: 4,
        errorCode: null,
        errorMessage: null,
    };
}

describe('Gmail UI presentation states', () => {
    it('does not claim connection while loading, unavailable or disconnected', () => {
        expect(gmailConnectionView(undefined, true, false)).toBe('loading');
        expect(gmailConnectionView(undefined, false, true)).toBe('unavailable');
        expect(gmailConnectionView({ ...status, connected: false }, false, false)).toBe('disconnected');
        expect(gmailConnectionView({ ...status, connected: false, connection: null }, false, false)).toBe(
            'disconnected',
        );
    });

    it('distinguishes connected from reauthorization-required', () => {
        expect(gmailConnectionView(status, false, false)).toBe('connected');
        expect(
            gmailConnectionView(
                { ...status, connected: false, connection: { ...status.connection!, status: 'REAUTH_REQUIRED' } },
                false,
                false,
            ),
        ).toBe('reauth');
    });

    it('does not mislabel partial discovery as successful extraction', () => {
        expect(gmailSyncOutcome(run('SUCCEEDED'))).toBe('success');
        expect(gmailSyncOutcome(run('PARTIAL'))).toBe('partial');
        expect(gmailSyncOutcome(run('RUNNING'))).toBe('running');
        expect(gmailSyncOutcome(run('FAILED'))).toBe('failed');
    });
});
