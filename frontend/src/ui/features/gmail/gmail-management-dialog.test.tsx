import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GmailStatus } from '@/infra/api/po-automation/contracts/gmail';
import { disconnectGmail, syncGmail } from '@/infra/api/po-automation/gmail';
import translations from '../../../../public/locales/en/common.json';
import { GmailManagementDialog } from './gmail-management-dialog';

vi.mock('@/infra/api/po-automation/gmail', () => ({
    getGmailStatus: vi.fn(),
    gmailConnectUrl: vi.fn(() => 'http://127.0.0.1:8000/api/v1/gmail/connect'),
    disconnectGmail: vi.fn(),
    syncGmail: vi.fn(),
}));

const i18n = i18next.createInstance();

beforeAll(async () => {
    await i18n.init({
        lng: 'en',
        defaultNS: 'common',
        fallbackLng: 'en',
        resources: { en: { common: translations } },
        interpolation: { escapeValue: false },
    });
});

const connected: GmailStatus = {
    connected: true,
    connection: { id: 9, email: 'orders@example.com', status: 'CONNECTED' },
    lastSync: {
        runId: 11,
        status: 'SUCCEEDED',
        pagesFetched: 2,
        messagesDiscovered: 15,
        newMessages: 3,
        errorCode: null,
        errorMessage: null,
    },
};

function renderDialog(
    status: GmailStatus | undefined = connected,
    options: { isError?: boolean; isLoading?: boolean } = {},
) {
    const onOpenChange = vi.fn();
    const onBeginAuthorization = vi.fn();
    const onStopAuthorizationCheck = vi.fn();
    const onRefreshStatus = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
        <I18nextProvider i18n={i18n}>
            <QueryClientProvider client={client}>
                <GmailManagementDialog
                    isOpen
                    onOpenChange={onOpenChange}
                    status={status}
                    isLoading={Boolean(options.isLoading)}
                    isError={Boolean(options.isError)}
                    error={new Error('private server detail')}
                    isCheckingAuthorization={false}
                    onBeginAuthorization={onBeginAuthorization}
                    onStopAuthorizationCheck={onStopAuthorizationCheck}
                    onRefreshStatus={onRefreshStatus}
                />
            </QueryClientProvider>
        </I18nextProvider>,
    );
    return { client, onOpenChange, onBeginAuthorization, onStopAuthorizationCheck, onRefreshStatus };
}

beforeEach(() => {
    vi.mocked(disconnectGmail).mockResolvedValue({ disconnected: true });
    vi.mocked(syncGmail).mockResolvedValue({
        runId: 12,
        status: 'SUCCEEDED',
        pagesFetched: 1,
        messagesDiscovered: 10,
        newMessages: 4,
        errorCode: null,
        errorMessage: null,
    });
    vi.clearAllMocks();
});

describe('Gmail management dialog', () => {
    it('displays the actual connected account and latest discovery metrics', async () => {
        renderDialog();
        expect(await screen.findByText('orders@example.com')).toBeInTheDocument();
        expect(screen.getByText('Messages discovered')).toBeInTheDocument();
        expect(screen.getByText('15')).toBeInTheDocument();
        expect(
            screen.getByText('These are email-discovery counts, not confirmed Purchase Orders.'),
        ).toBeInTheDocument();
    });

    it('uses an external browser tab for OAuth and never handles the callback in React', async () => {
        const user = userEvent.setup();
        const { onBeginAuthorization } = renderDialog({ ...connected, connected: false, connection: null });
        const link = await screen.findByRole('link', { name: 'Connect Gmail' });
        expect(link).toHaveAttribute('href', 'http://127.0.0.1:8000/api/v1/gmail/connect');
        expect(link).toHaveAttribute('target', '_blank');
        await user.click(link);
        expect(onBeginAuthorization).toHaveBeenCalledOnce();
        expect(screen.queryByRole('button', { name: 'Sync Gmail' })).not.toBeInTheDocument();
    });

    it('shows reauthorization without claiming the account is connected', async () => {
        renderDialog({
            ...connected,
            connected: false,
            connection: { ...connected.connection!, status: 'REAUTH_REQUIRED' },
        });
        expect(await screen.findByRole('link', { name: 'Reconnect Gmail' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Sync Gmail' })).not.toBeInTheDocument();
    });

    it('does not invent connected status when the backend is unavailable', async () => {
        const user = userEvent.setup();
        const { onRefreshStatus } = renderDialog(undefined, { isError: true });
        expect(await screen.findByRole('alert')).toHaveTextContent('Gmail status is unavailable');
        expect(screen.queryByRole('link', { name: 'Connect Gmail' })).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Try again' }));
        expect(onRefreshStatus).toHaveBeenCalledOnce();
    });

    it('synchronizes Gmail and reports message discovery without suggesting extraction is finished', async () => {
        const user = userEvent.setup();
        const { client } = renderDialog();
        const invalidate = vi.spyOn(client, 'invalidateQueries');
        await user.click(await screen.findByRole('button', { name: 'Sync Gmail' }));
        await waitFor(() => expect(syncGmail).toHaveBeenCalledTimes(1));
        expect(await screen.findByText('4 new message(s) queued for processing.')).toBeInTheDocument();
        expect(invalidate).toHaveBeenCalledWith({ queryKey: ['requests'] });
        expect(invalidate).toHaveBeenCalledWith({ queryKey: ['processing'] });
    });

    it('requires an explicit disconnect confirmation, preserving imported data', async () => {
        const user = userEvent.setup();
        renderDialog();
        await user.click(await screen.findByRole('button', { name: 'Disconnect Gmail' }));
        expect(screen.getByText(/Saved Requests and Purchase Orders will remain unchanged/)).toBeInTheDocument();
        expect(disconnectGmail).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: 'Confirm disconnect' }));
        await waitFor(() => expect(disconnectGmail).toHaveBeenCalledOnce());
    });

    it('keeps confirmation and offers feedback if the disconnect call fails', async () => {
        vi.mocked(disconnectGmail).mockRejectedValue(new Error('offline'));
        const user = userEvent.setup();
        renderDialog();
        await user.click(await screen.findByRole('button', { name: 'Disconnect Gmail' }));
        await user.click(screen.getByRole('button', { name: 'Confirm disconnect' }));
        expect(await screen.findByText('Unable to disconnect Gmail. Try again.')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Confirm disconnect' })).toBeInTheDocument();
    });
});
