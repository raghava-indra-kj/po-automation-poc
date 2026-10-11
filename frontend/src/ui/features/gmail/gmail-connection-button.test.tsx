import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getGmailStatus, syncGmail, disconnectGmail } from '@/infra/api/po-automation/gmail';
import translations from '../../../../public/locales/en/common.json';
import { GmailConnectionButton } from './gmail-connection-button';
import { poQueryKeys } from '@/ui/query/po-query-keys';

vi.mock('@/infra/api/po-automation/gmail', () => ({
    getGmailStatus: vi.fn(),
    syncGmail: vi.fn(),
    disconnectGmail: vi.fn(),
    gmailConnectUrl: vi.fn(() => '/connect'),
}));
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
function renderControl() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const view = render(
        <I18nextProvider i18n={i18n}>
            <QueryClientProvider client={client}>
                <GmailConnectionButton />
                <button type="button">Outside</button>
            </QueryClientProvider>
        </I18nextProvider>,
    );
    return { ...view, client };
}
const connected = {
    connected: true,
    connection: { id: 1, email: 'orders@example.com', status: 'CONNECTED' as const },
    lastSync: null,
};

describe('Requests email split button', () => {
    it('syncs a connected account and disconnects through the dropdown', async () => {
        const user = userEvent.setup();
        vi.mocked(getGmailStatus).mockResolvedValue(connected);
        vi.mocked(syncGmail).mockResolvedValue({
            runId: 2,
            status: 'SUCCEEDED',
            pagesFetched: 1,
            messagesDiscovered: 2,
            newMessages: 2,
            errorCode: null,
            errorMessage: null,
        });
        vi.mocked(disconnectGmail).mockImplementation(async () => {
            vi.mocked(getGmailStatus).mockResolvedValue({ connected: false, connection: null, lastSync: null });
            return { disconnected: true };
        });
        renderControl();
        await user.click(await screen.findByRole('button', { name: 'Sync Emails' }));
        await waitFor(() => expect(syncGmail).toHaveBeenCalledOnce());
        expect(await screen.findByRole('status')).toHaveTextContent('2 new');
        const options = screen.getByRole('button', { name: 'Email Connection Options' });
        await waitFor(() => expect(options).toBeEnabled());
        await user.click(options);
        expect(screen.getByText('orders@example.com')).toBeInTheDocument();
        await user.keyboard('{Escape}');
        expect(screen.queryByRole('button', { name: 'Disconnect' })).not.toBeInTheDocument();
        await waitFor(() => expect(options).toHaveFocus());
        await user.click(options);
        await user.click(screen.getByRole('button', { name: 'Disconnect' }));
        await waitFor(() => expect(disconnectGmail).toHaveBeenCalledOnce());
        expect(await screen.findByRole('button', { name: 'Connect Emails' })).toBeInTheDocument();
    });
    it('offers reconnection instead of sync when authorization has expired', async () => {
        vi.mocked(getGmailStatus).mockResolvedValue({
            ...connected,
            connected: false,
            connection: { ...connected.connection, status: 'REAUTH_REQUIRED' },
        });
        renderControl();
        expect(await screen.findByRole('button', { name: 'Reconnect Emails' })).toBeEnabled();
        expect(screen.queryByRole('button', { name: 'Sync Emails' })).not.toBeInTheDocument();
        expect(syncGmail).not.toHaveBeenCalled();
    });
    it('dismisses authorization feedback while still detecting a successful connection', async () => {
        const user = userEvent.setup();
        const open = vi.spyOn(window, 'open').mockReturnValue(null);
        vi.mocked(getGmailStatus).mockResolvedValue({ connected: false, connection: null, lastSync: null });
        const { client } = renderControl();
        const connect = await screen.findByRole('button', { name: 'Connect Emails' });
        await user.click(connect);
        expect(open).toHaveBeenCalledWith('/connect', '_blank', 'noopener,noreferrer');
        expect(await screen.findByRole('status')).toHaveTextContent('Waiting for email authorization');
        await user.click(screen.getByRole('button', { name: 'Dismiss Email Status' }));
        await waitFor(() => expect(screen.queryByRole('group', { name: 'Email Status' })).not.toBeInTheDocument());
        await waitFor(() => expect(connect).toHaveFocus());
        vi.mocked(getGmailStatus).mockResolvedValue(connected);
        await act(async () => {
            await client.invalidateQueries({ queryKey: poQueryKeys.gmail.status });
        });
        expect(await screen.findByRole('button', { name: 'Sync Emails' })).toBeEnabled();
        expect(disconnectGmail).not.toHaveBeenCalled();
        open.mockRestore();
    });
    it('dismisses sync results with Escape or outside click and shows the next result', async () => {
        const user = userEvent.setup();
        vi.mocked(getGmailStatus).mockResolvedValue(connected);
        vi.mocked(syncGmail).mockResolvedValue({
            runId: 3,
            status: 'SUCCEEDED',
            pagesFetched: 1,
            messagesDiscovered: 0,
            newMessages: 0,
            errorCode: null,
            errorMessage: null,
        });
        renderControl();
        const syncButton = await screen.findByRole('button', { name: 'Sync Emails' });
        await user.click(syncButton);
        expect(await screen.findByRole('status')).toHaveTextContent('No new emails found.');
        await user.keyboard('{Escape}');
        await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
        await user.click(syncButton);
        expect(await screen.findByRole('status')).toHaveTextContent('No new emails found.');
        await user.click(screen.getByRole('button', { name: 'Outside' }));
        await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
    });
    it('shows a dismissible error without overlapping the account menu', async () => {
        const user = userEvent.setup();
        vi.mocked(getGmailStatus).mockResolvedValue(connected);
        vi.mocked(syncGmail).mockRejectedValue(new Error('Sync failed.'));
        renderControl();
        await user.click(await screen.findByRole('button', { name: 'Sync Emails' }));
        expect(await screen.findByRole('alert')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Dismiss Email Status' }));
        await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
        await user.click(screen.getByRole('button', { name: 'Email Connection Options' }));
        expect(await screen.findByRole('button', { name: 'Disconnect' })).toBeInTheDocument();
        expect(screen.queryByRole('group', { name: 'Email Status' })).not.toBeInTheDocument();
    });
    it('closes the connected account panel without disconnecting the account', async () => {
        const user = userEvent.setup();
        vi.mocked(getGmailStatus).mockResolvedValue(connected);
        renderControl();
        const options = await screen.findByRole('button', { name: 'Email Connection Options' });
        await user.click(options);
        expect(await screen.findByText('Connected to Gmail')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Close Email Connection Options' }));
        await waitFor(() => expect(screen.queryByRole('button', { name: 'Disconnect' })).not.toBeInTheDocument());
        await waitFor(() => expect(options).toHaveFocus());
        await user.click(options);
        expect(await screen.findByText('orders@example.com')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Outside' }));
        await waitFor(() => expect(screen.queryByRole('button', { name: 'Disconnect' })).not.toBeInTheDocument());
        expect(disconnectGmail).not.toHaveBeenCalled();
    });
});
