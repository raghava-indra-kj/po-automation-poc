import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, ApiErrorKind } from '@/infra/api/api-error';
import { resetDemo } from '@/infra/api/po-automation/demo';
import type { ResetResponse } from '@/infra/api/po-automation/contracts/demo';
import translations from '../../../../public/locales/en/common.json';
import { DemoResetDialog } from './demo-reset-dialog';

vi.mock('@/infra/api/po-automation/demo', () => ({ resetDemo: vi.fn() }));

const i18n = i18next.createInstance();

beforeAll(async () => {
    await i18n.init({
        lng: 'en',
        fallbackLng: 'en',
        defaultNS: 'common',
        resources: { en: { common: translations } },
        interpolation: { escapeValue: false },
    });
});

const result: ResetResponse = {
    scope: 'all',
    deleted: {
        purchaseOrders: 1,
        poRequests: 2,
        sourceDocuments: 3,
        mailMessages: 5,
        mailSyncRuns: 6,
        processingJobs: 7,
        processingAttempts: 8,
    },
    filesDeleted: 9,
    fileCleanupFailures: 0,
};

function renderDialog() {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const onOpenChange = vi.fn();
    const onCompleted = vi.fn();
    const view = render(
        <I18nextProvider i18n={i18n}>
            <QueryClientProvider client={queryClient}>
                <DemoResetDialog isOpen onOpenChange={onOpenChange} onCompleted={onCompleted} />
            </QueryClientProvider>
        </I18nextProvider>,
    );
    return { ...view, queryClient, onOpenChange, onCompleted };
}

beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(resetDemo).mockResolvedValue(result);
});

describe('demo reset dialog', () => {
    it('offers a simple confirmation and only resets after an explicit button press', async () => {
        const user = userEvent.setup();
        renderDialog();
        const confirm = await screen.findByRole('button', { name: 'Reset' });
        expect(screen.getByText('Are you sure you want to reset demo data?')).toBeInTheDocument();
        expect(
            screen.getByText(
                'This will delete all products, discounts, unit conversions, customers and delivery addresses, requests, purchase orders, delivery plans, uploaded documents, product images, and imported email history. No products will be restored. Emails in the mailbox and application settings are not touched.',
            ),
        ).toBeInTheDocument();
        expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
        expect(screen.queryByRole('radio')).not.toBeInTheDocument();
        expect(confirm).toBeEnabled();
        expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
        expect(resetDemo).not.toHaveBeenCalled();
        await user.click(confirm);
        await waitFor(() => expect(resetDemo).toHaveBeenCalledOnce());
    });

    it('cancels without resetting any data', async () => {
        const user = userEvent.setup();
        const { onOpenChange, onCompleted } = renderDialog();
        await user.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(onOpenChange).toHaveBeenCalledWith(false);
        expect(resetDemo).not.toHaveBeenCalled();
        expect(onCompleted).not.toHaveBeenCalled();
    });

    it('shows a compact success result and refreshes affected data', async () => {
        const user = userEvent.setup();
        const { queryClient, onCompleted } = renderDialog();
        const invalidation = vi.spyOn(queryClient, 'invalidateQueries');
        await user.click(screen.getByRole('button', { name: 'Reset' }));
        expect(await screen.findByText('Demo data reset.')).toBeInTheDocument();
        const resultPanel = screen.getByRole('status');
        expect(within(resultPanel).queryByText('Accepted orders')).not.toBeInTheDocument();
        expect(within(resultPanel).queryByText('Files deleted')).not.toBeInTheDocument();
        expect(resultPanel).not.toHaveTextContent(/mailbox/i);
        expect(screen.getByRole('button', { name: 'Done' })).toBeEnabled();
        await waitFor(() => expect(onCompleted).toHaveBeenCalledOnce());
        for (const key of [
            ['requests'],
            ['purchase-orders'],
            ['processing'],
            ['documents'],
            ['customer-master'],
            ['customers'],
            ['products'],
            ['mail', 'status'],
        ]) {
            expect(invalidation).toHaveBeenCalledWith({ queryKey: key });
        }
        expect(screen.queryByRole('button', { name: 'Reset' })).not.toBeInTheDocument();
    });

    it('allows retrying after an active-processing conflict', async () => {
        vi.mocked(resetDemo).mockRejectedValueOnce(
            new ApiError({ kind: ApiErrorKind.Http, status: 409, code: 'demo.busy', service: 'po-automation' }),
        );
        const user = userEvent.setup();
        const { onCompleted } = renderDialog();
        await user.click(screen.getByRole('button', { name: 'Reset' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('Wait for it to finish');
        expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();
        expect(onCompleted).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: 'Reset' }));
        await waitFor(() => expect(resetDemo).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(onCompleted).toHaveBeenCalledOnce());
    });

    it('explains local-only restrictions without claiming reset succeeded', async () => {
        vi.mocked(resetDemo).mockRejectedValue(
            new ApiError({ kind: ApiErrorKind.Http, status: 403, code: 'demo.local_only', service: 'po-automation' }),
        );
        const user = userEvent.setup();
        const { onCompleted } = renderDialog();
        await user.click(screen.getByRole('button', { name: 'Reset' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('local computer');
        expect(onCompleted).not.toHaveBeenCalled();
    });

    it('distinguishes file cleanup failures after the database transaction succeeds', async () => {
        vi.mocked(resetDemo).mockResolvedValue({ ...result, fileCleanupFailures: 2 });
        const user = userEvent.setup();
        renderDialog();
        await user.click(screen.getByRole('button', { name: 'Reset' }));
        expect(await screen.findByText('Demo data reset with warnings.')).toBeInTheDocument();
        expect(screen.getByRole('alert')).toHaveTextContent('2 local file(s) could not be deleted');
    });

    it('prevents closing and repeat submission while reset is still pending', async () => {
        let resolveReset!: (result: ResetResponse) => void;
        vi.mocked(resetDemo).mockImplementation(
            () =>
                new Promise((resolve) => {
                    resolveReset = resolve;
                }),
        );
        const user = userEvent.setup();
        const { onOpenChange } = renderDialog();
        await user.click(screen.getByRole('button', { name: 'Reset' }));
        expect(resetDemo).toHaveBeenCalledOnce();
        expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
        expect(screen.queryByRole('button', { name: /Close/i })).not.toBeInTheDocument();
        await user.keyboard('{Escape}');
        expect(resetDemo).toHaveBeenCalledOnce();
        expect(onOpenChange).not.toHaveBeenCalled();
        resolveReset(result);
        expect(await screen.findByText('Demo data reset.')).toBeInTheDocument();
    });
});
