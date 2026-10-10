import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getGmailStatus, syncGmail } from '@/infra/api/po-automation/gmail';
import translations from '../../../../public/locales/en/common.json';
import { GmailSyncButton } from './gmail-sync-button';

vi.mock('@/infra/api/po-automation/gmail', () => ({ getGmailStatus: vi.fn(), syncGmail: vi.fn() }));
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
function renderButton() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
        <I18nextProvider i18n={i18n}>
            <QueryClientProvider client={client}>
                <GmailSyncButton />
            </QueryClientProvider>
        </I18nextProvider>,
    );
}

beforeEach(() => {
    vi.clearAllMocks();
});

describe('Requests Gmail sync action', () => {
    it('remains disabled when no Gmail account is connected', async () => {
        vi.mocked(getGmailStatus).mockResolvedValue({ connected: false, connection: null, lastSync: null });
        renderButton();
        const button = await screen.findByRole('button', { name: 'Sync Gmail' });
        await waitFor(() => expect(getGmailStatus).toHaveBeenCalled());
        expect(button).toBeDisabled();
        expect(syncGmail).not.toHaveBeenCalled();
    });

    it('enables connected sync and displays a partial run accurately', async () => {
        const user = userEvent.setup();
        vi.mocked(getGmailStatus).mockResolvedValue({
            connected: true,
            connection: { id: 1, email: 'orders@example.com', status: 'CONNECTED' },
            lastSync: null,
        });
        vi.mocked(syncGmail).mockResolvedValue({
            runId: 2,
            status: 'PARTIAL',
            pagesFetched: 2,
            messagesDiscovered: 6,
            newMessages: 3,
            errorCode: 'gmail.page_limit',
            errorMessage: 'Page limit reached.',
        });
        renderButton();
        const button = await screen.findByRole('button', { name: 'Sync Gmail' });
        await waitFor(() => expect(button).toBeEnabled());
        await user.click(button);
        await waitFor(() => expect(syncGmail).toHaveBeenCalledOnce());
        expect(await screen.findByText(/3 new message\(s\) discovered; synchronization stopped/)).toBeInTheDocument();
    });
});
