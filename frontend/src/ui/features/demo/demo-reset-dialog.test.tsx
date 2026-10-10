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
    scope: 'gmail',
    deleted: {
        purchaseOrders: 1,
        poRequests: 2,
        sourceDocuments: 3,
        gmailMessages: 5,
        gmailSyncRuns: 6,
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
    it('requires an explicit confirmation; Gmail data is the default scope', async () => {
        const user = userEvent.setup();
        renderDialog();
        const confirm = await screen.findByRole('button', { name: 'Reset selected data' });
        expect(screen.getByRole('radio', { name: /Gmail data only/i })).toBeChecked();
        expect(confirm).toBeDisabled();
        expect(resetDemo).not.toHaveBeenCalled();
        await user.type(screen.getByRole('textbox', { name: 'Type RESET to confirm' }), 'RESET');
        expect(confirm).toBeEnabled();
        await user.click(confirm);
        await waitFor(() => expect(resetDemo).toHaveBeenCalledWith('gmail'));
    });

    it('clears confirmation after changing scope, and only resets the selected data', async () => {
        const user = userEvent.setup();
        const { onCompleted } = renderDialog();
        await user.type(screen.getByRole('textbox', { name: 'Type RESET to confirm' }), 'RESET');
        await user.click(screen.getByRole('radio', { name: /All demo data/i }));
        expect(screen.getByRole('textbox', { name: 'Type RESET to confirm' })).toHaveValue('');
        expect(screen.getByRole('button', { name: 'Reset selected data' })).toBeDisabled();
        await user.type(screen.getByRole('textbox', { name: 'Type RESET to confirm' }), 'RESET');
        vi.mocked(resetDemo).mockResolvedValue({ ...result, scope: 'all' });
        await user.click(screen.getByRole('button', { name: 'Reset selected data' }));
        await waitFor(() => expect(resetDemo).toHaveBeenCalledWith('all'));
        await waitFor(() => expect(onCompleted).toHaveBeenCalledOnce());
        expect(screen.getByText('All local demonstration business records were cleared.')).toBeInTheDocument();
    });

    it('shows backend record counts, including zero and file count, after confirmed success', async () => {
        const user = userEvent.setup();
        const { queryClient, onCompleted } = renderDialog();
        const invalidation = vi.spyOn(queryClient, 'invalidateQueries');
        await user.type(screen.getByRole('textbox', { name: 'Type RESET to confirm' }), 'RESET');
        await user.click(screen.getByRole('button', { name: 'Reset selected data' }));
        expect(await screen.findByText('Reset completed')).toBeInTheDocument();
        const resultPanel = screen.getByRole('status');
        expect(within(resultPanel).getByText('Accepted orders').nextElementSibling).toHaveTextContent('1');
        expect(within(resultPanel).getByText('Files deleted').nextElementSibling).toHaveTextContent('9');
        await waitFor(() => expect(onCompleted).toHaveBeenCalledOnce());
        for (const key of [['requests'], ['purchase-orders'], ['processing'], ['documents'], ['gmail', 'status']]) {
            expect(invalidation).toHaveBeenCalledWith({ queryKey: key });
        }
        expect(screen.queryByRole('button', { name: 'Reset selected data' })).not.toBeInTheDocument();
    });

    it('keeps scope and confirmation on active-processing conflict, so the user may retry', async () => {
        vi.mocked(resetDemo).mockRejectedValueOnce(
            new ApiError({ kind: ApiErrorKind.Http, status: 409, code: 'demo.busy', service: 'po-automation' }),
        );
        const user = userEvent.setup();
        const { onCompleted } = renderDialog();
        const input = screen.getByRole('textbox', { name: 'Type RESET to confirm' });
        await user.type(input, 'RESET');
        await user.click(screen.getByRole('button', { name: 'Reset selected data' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('Wait for it to finish');
        expect(input).toHaveValue('RESET');
        expect(onCompleted).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: 'Reset selected data' }));
        await waitFor(() => expect(resetDemo).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(onCompleted).toHaveBeenCalledOnce());
    });

    it('explains local-only restrictions without claiming reset succeeded', async () => {
        vi.mocked(resetDemo).mockRejectedValue(
            new ApiError({ kind: ApiErrorKind.Http, status: 403, code: 'demo.local_only', service: 'po-automation' }),
        );
        const user = userEvent.setup();
        const { onCompleted } = renderDialog();
        await user.type(screen.getByRole('textbox', { name: 'Type RESET to confirm' }), 'RESET');
        await user.click(screen.getByRole('button', { name: 'Reset selected data' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('local computer');
        expect(onCompleted).not.toHaveBeenCalled();
    });

    it('distinguishes file cleanup failures after the database transaction succeeds', async () => {
        vi.mocked(resetDemo).mockResolvedValue({ ...result, fileCleanupFailures: 2 });
        const user = userEvent.setup();
        renderDialog();
        await user.type(screen.getByRole('textbox', { name: 'Type RESET to confirm' }), 'RESET');
        await user.click(screen.getByRole('button', { name: 'Reset selected data' }));
        expect(await screen.findByText('Database reset completed with file-cleanup warnings')).toBeInTheDocument();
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
        await user.type(screen.getByRole('textbox', { name: 'Type RESET to confirm' }), 'RESET');
        await user.click(screen.getByRole('button', { name: 'Reset selected data' }));
        expect(resetDemo).toHaveBeenCalledOnce();
        expect(screen.getByRole('radio', { name: /All demo data/i })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
        expect(onOpenChange).not.toHaveBeenCalled();
        resolveReset(result);
        expect(await screen.findByText('Reset completed')).toBeInTheDocument();
    });
});
