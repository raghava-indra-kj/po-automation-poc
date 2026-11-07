import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MailStatus } from '@/infra/api/po-automation/contracts/mail';
import { getMailStatus, syncMail } from '@/infra/api/po-automation/mail';
import translations from '../../../../public/locales/en/common.json';
import { MailSyncButton } from './mail-sync-button';
import { lastSyncFailure, mailView } from './mail-presentation';

vi.mock('@/infra/api/po-automation/mail', () => ({ getMailStatus: vi.fn(), syncMail: vi.fn() }));

const i18n = i18next.createInstance();
beforeAll(async () => {
    await i18n.init({
        lng: 'en',
        defaultNS: 'common',
        resources: { en: { common: translations } },
        interpolation: { escapeValue: false },
    });
});
beforeEach(() => {
    vi.clearAllMocks();
});

const ready: MailStatus = {
    configured: true,
    address: 'orders@example.com',
    folder: 'INBOX',
    missingSettings: [],
    lastSync: null,
};
const synced = {
    runId: 2,
    status: 'SUCCEEDED' as const,
    messagesDiscovered: 2,
    newMessages: 2,
    finishedAt: '2026-11-07T05:30:00Z',
    errorCode: null,
    errorMessage: null,
};

function renderControl() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    return render(
        <I18nextProvider i18n={i18n}>
            <QueryClientProvider client={client}>
                <MailSyncButton />
                <button type="button">Outside</button>
            </QueryClientProvider>
        </I18nextProvider>,
    );
}

describe('Requests Sync Emails button', () => {
    it('syncs the mailbox and shows its address and latest sync in the options', async () => {
        const user = userEvent.setup();
        vi.mocked(getMailStatus).mockResolvedValue(ready);
        vi.mocked(syncMail).mockImplementation(async () => {
            vi.mocked(getMailStatus).mockResolvedValue({ ...ready, lastSync: synced });
            return synced;
        });
        renderControl();
        const button = await screen.findByRole('button', { name: 'Sync Emails' });
        await waitFor(() => expect(button).toBeEnabled());
        await user.click(button);
        expect(await screen.findByRole('status')).toHaveTextContent('2 new emails queued for processing.');
        await user.click(screen.getByRole('button', { name: 'Email Options' }));
        const options = await screen.findByRole('dialog', { name: 'Email Options' });
        expect(within(options).getByText('orders@example.com')).toBeInTheDocument();
        expect(
            within(options).getByText('Receives purchase orders in INBOX and sends every reply.'),
        ).toBeInTheDocument();
        expect(within(options).getByText(/^Last sync .*: 2 new emails\.$/)).toBeInTheDocument();
        await user.keyboard('{Escape}');
        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Email Options' })).not.toBeInTheDocument());
    });

    it('lists the missing settings instead of syncing when email is not set up', async () => {
        const user = userEvent.setup();
        vi.mocked(getMailStatus).mockResolvedValue({
            ...ready,
            configured: false,
            address: null,
            missingSettings: ['APP_MAIL_PASSWORD', 'APP_MAIL_SMTP_HOST'],
        });
        renderControl();
        const button = await screen.findByRole('button', { name: 'Sync Emails' });
        await waitFor(() => expect(button).toBeEnabled());
        expect(screen.queryByRole('button', { name: 'Email Options' })).not.toBeInTheDocument();
        await user.click(button);
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('Email is not set up.');
        expect(
            within(alert)
                .getAllByRole('listitem')
                .map((item) => item.textContent),
        ).toEqual(['APP_MAIL_PASSWORD', 'APP_MAIL_SMTP_HOST']);
        expect(syncMail).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: 'Outside' }));
        await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    });

    it('explains a failed sync with the reason the backend recorded', async () => {
        const user = userEvent.setup();
        vi.mocked(getMailStatus).mockResolvedValue(ready);
        vi.mocked(syncMail).mockImplementation(async () => {
            vi.mocked(getMailStatus).mockResolvedValue({
                ...ready,
                lastSync: {
                    ...synced,
                    status: 'FAILED',
                    newMessages: 0,
                    errorCode: 'mail.login_failed',
                    errorMessage: 'The mail server rejected the username or password.',
                },
            });
            throw new Error('Bad Gateway');
        });
        renderControl();
        const button = await screen.findByRole('button', { name: 'Sync Emails' });
        await waitFor(() => expect(button).toBeEnabled());
        await user.click(button);
        expect(await screen.findByRole('alert')).toHaveTextContent(
            'The mail server rejected the username or password.',
        );
        await user.click(screen.getByRole('button', { name: 'Dismiss Email Status' }));
        await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
        await waitFor(() => expect(button).toHaveFocus());
    });
});

describe('mail presentation', () => {
    it('never shows a failed or missing status as a working mailbox', () => {
        expect(mailView(undefined, true, false)).toBe('loading');
        expect(mailView(ready, false, true)).toBe('unavailable');
        expect(mailView(ready, false, false)).toBe('ready');
        expect(mailView({ ...ready, configured: false }, false, false)).toBe('notConfigured');
        expect(lastSyncFailure({ ...ready, lastSync: synced })).toBeNull();
        expect(
            lastSyncFailure({ ...ready, lastSync: { ...synced, status: 'FAILED', errorMessage: 'Unreachable.' } }),
        ).toBe('Unreachable.');
    });
});
