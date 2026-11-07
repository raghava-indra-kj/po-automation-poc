import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getProcessingJob, listProcessingIssues, retryProcessingJob } from '@/infra/api/po-automation/processing';
import type {
    ProcessingIssue,
    ProcessingIssuePage,
    ProcessingJob,
    ProcessingQuery,
} from '@/infra/api/po-automation/contracts/processing';
import translations from '../../../../public/locales/en/common.json';
import ProcessingIssuesPage from './pages/processing-issues-page';

vi.mock('@/infra/api/po-automation/processing', () => ({
    listProcessingIssues: vi.fn(),
    getProcessingJob: vi.fn(),
    retryProcessingJob: vi.fn(),
}));

const testI18n = i18next.createInstance();

beforeAll(async () => {
    await testI18n.init({
        lng: 'en',
        fallbackLng: 'en',
        defaultNS: 'common',
        resources: { en: { common: translations } },
        interpolation: { escapeValue: false },
    });
});

function issue(jobId: number, overrides: Partial<ProcessingIssue> = {}): ProcessingIssue {
    return {
        jobId,
        stage: 'EXTRACT',
        status: 'FAILED',
        mailMessageId: null,
        sourceDocumentId: 45,
        attemptCount: 3,
        maxAttempts: 3,
        nextAttemptAt: '2026-10-09T10:20:00Z',
        lastErrorCode: 'ai.timeout',
        lastErrorMessage: 'The provider timed out.',
        createdAt: '2026-10-09T10:00:00Z',
        updatedAt: '2026-10-09T10:21:00Z',
        ...overrides,
    };
}

function jobDetails(jobId: number): ProcessingJob {
    return {
        ...issue(jobId),
        leaseExpiresAt: null,
        completedAt: '2026-10-09T10:21:00Z',
        attempts: [
            {
                id: 1,
                attemptNumber: 1,
                status: 'FAILED',
                startedAt: '2026-10-09T10:00:00Z',
                finishedAt: '2026-10-09T10:01:00Z',
                errorCode: 'ai.rate_limit',
                errorMessage: 'Provider rate limited.',
                isRetryable: true,
                httpStatus: 429,
                provider: 'OpenAI',
                model: 'test-model',
                providerRequestId: 'req-123',
                durationMs: 350,
            },
            {
                id: 2,
                attemptNumber: 2,
                status: 'FAILED',
                startedAt: '2026-10-09T10:02:00Z',
                finishedAt: '2026-10-09T10:03:00Z',
                errorCode: 'ai.timeout',
                errorMessage: 'The provider timed out.',
                isRetryable: true,
                httpStatus: null,
                provider: 'OpenAI',
                model: 'test-model',
                providerRequestId: null,
                durationMs: 2000,
            },
        ],
    };
}

let rows: ProcessingIssue[];
function filteredPage(query: ProcessingQuery = {}): ProcessingIssuePage {
    const matching = rows.filter((row) => !query.status || row.status === query.status);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    return { items: matching.slice((page - 1) * pageSize, page * pageSize), page, pageSize, total: matching.length };
}

function LocationProbe() {
    const { search } = useLocation();
    return <output data-testid="issues-location">{search}</output>;
}

function renderPage(path = '/processing-issues') {
    const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
    });
    const view = render(
        <I18nextProvider i18n={testI18n}>
            <QueryClientProvider client={queryClient}>
                <MemoryRouter initialEntries={[path]}>
                    <Routes>
                        <Route
                            path="/processing-issues"
                            element={
                                <>
                                    <ProcessingIssuesPage />
                                    <LocationProbe />
                                </>
                            }
                        />
                    </Routes>
                </MemoryRouter>
            </QueryClientProvider>
        </I18nextProvider>,
    );
    return { ...view, queryClient };
}

beforeEach(() => {
    vi.resetAllMocks();
    rows = [
        issue(11),
        issue(12, {
            stage: 'FETCH_MESSAGE',
            mailMessageId: 7,
            sourceDocumentId: null,
            status: 'RETRY_WAIT',
            lastErrorCode: 'mail.unavailable',
            lastErrorMessage: 'The mail server could not be reached.',
            nextAttemptAt: '2026-10-09T11:00:00Z',
        }),
    ];
    vi.mocked(listProcessingIssues).mockImplementation(async (params) => filteredPage(params));
    vi.mocked(getProcessingJob).mockImplementation(async (id) => jobDetails(id));
    vi.mocked(retryProcessingJob).mockImplementation(async (id) => {
        const original = rows.find((row) => row.jobId === id);
        if (!original) throw new Error('Not found');
        rows = rows.filter((row) => row.jobId !== id);
        return { ...original, status: 'PENDING' };
    });
});

describe('Processing Issues page', () => {
    it('uses backend rows, statuses, references, attempts, and the supported filter', async () => {
        renderPage();
        expect(await screen.findByText('Document #45')).toBeInTheDocument();
        expect(screen.getByText('Email #7')).toBeInTheDocument();
        expect(screen.getByText('Extract PO')).toBeInTheDocument();
        expect(screen.getByText('Fetch message')).toBeInTheDocument();
        expect(screen.getByText('1–2 of 2 issues')).toBeInTheDocument();
        expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(1);
        expect(screen.getAllByRole('button', { name: 'View' })).toHaveLength(2);
        expect(listProcessingIssues).toHaveBeenCalledWith({ page: 1, pageSize: 20 });
        expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
        expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
            'Source Record',
            'Stage',
            'Status',
            'Attempts',
            'Updated Date',
            'Latest Error',
            'Action',
        ]);
        expect(screen.getByRole('button', { name: 'Page 1' })).toHaveTextContent(/^1$/);
    });

    it('filters by retry-waiting, resets page and uses backend pagination', async () => {
        const user = userEvent.setup();
        renderPage('/processing-issues?page=3');
        await waitFor(() => expect(screen.getByTestId('issues-location')).not.toHaveTextContent('page=3'));
        await user.click(screen.getByRole('button', { name: /Status/ }));
        await user.click(screen.getByRole('option', { name: 'Retry Scheduled' }));
        expect(await screen.findByText('Email #7')).toBeInTheDocument();
        expect(screen.queryByText('Document #45')).not.toBeInTheDocument();
        expect(screen.getByTestId('issues-location')).toHaveTextContent('status=RETRY_WAIT');
        expect(vi.mocked(listProcessingIssues).mock.calls.some(([query]) => query?.status === 'RETRY_WAIT')).toBe(true);
    });

    it('pages using server data instead of client-side slicing', async () => {
        const user = userEvent.setup();
        rows = Array.from({ length: 23 }, (_, index) => issue(index + 1, { sourceDocumentId: index + 1 }));
        renderPage();
        await user.click(await screen.findByRole('button', { name: 'Page 2' }));
        expect(await screen.findByText('Document #21')).toBeInTheDocument();
        expect(screen.getByText('21–23 of 23 issues')).toBeInTheDocument();
        expect(vi.mocked(listProcessingIssues).mock.calls.some(([query]) => query?.page === 2)).toBe(true);
    });

    it('opens attempt details including provider diagnostics and past failures', async () => {
        const user = userEvent.setup();
        renderPage();
        await screen.findByText('Document #45');
        await user.click(screen.getAllByRole('button', { name: 'View' })[0]);
        expect(await screen.findByText('Attempt history')).toBeInTheDocument();
        expect(screen.getByText('Attempt 1')).toBeInTheDocument();
        expect(screen.getByText('Attempt 2')).toBeInTheDocument();
        expect(screen.getByText('Provider rate limited.')).toBeInTheDocument();
        expect(screen.getByText('req-123')).toBeInTheDocument();
        expect(getProcessingJob).toHaveBeenCalledWith(11);
    });

    it('retries only failed jobs, shows the scheduled outcome, and refreshes the list', async () => {
        const user = userEvent.setup();
        renderPage();
        await screen.findByText('Document #45');
        await user.click(screen.getByRole('button', { name: 'Retry' }));
        expect(
            await screen.findByText('Retry scheduled for Job #11. Processing continues automatically.'),
        ).toBeInTheDocument();
        await waitFor(() => expect(screen.queryByText('Document #45')).not.toBeInTheDocument());
        expect(screen.getByText('Email #7')).toBeInTheDocument();
        expect(vi.mocked(retryProcessingJob).mock.calls[0][0]).toBe(11);
    });

    it('preserves an issue and explains a failed retry without claiming success', async () => {
        const user = userEvent.setup();
        vi.mocked(retryProcessingJob).mockRejectedValue(new Error('worker offline'));
        renderPage();
        await user.click(await screen.findByRole('button', { name: 'Retry' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('Unable to schedule a retry');
        expect(screen.getByText('Document #45')).toBeInTheDocument();
    });

    it('uses correct empty and filtered-empty states', async () => {
        rows = [];
        const empty = renderPage();
        expect(await screen.findByText('No Processing Issues')).toBeInTheDocument();
        empty.unmount();
        renderPage('/processing-issues?status=RETRY_WAIT');
        expect(await screen.findByText('No Matching Processing Issues')).toBeInTheDocument();
    });

    it('shows loading while the initial issues request is pending', () => {
        vi.mocked(listProcessingIssues).mockImplementation(() => new Promise<ProcessingIssuePage>(() => undefined));
        renderPage();
        expect(screen.getByText('Loading processing issues…')).toHaveAttribute('role', 'status');
    });

    it('shows a recoverable details error without hiding the issues table', async () => {
        const user = userEvent.setup();
        vi.mocked(getProcessingJob).mockRejectedValue(new Error('offline'));
        renderPage();
        await user.click((await screen.findAllByRole('button', { name: 'View' }))[0]);
        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('Unable to load information');
        vi.mocked(getProcessingJob).mockImplementation(async (id) => jobDetails(id));
        await user.click(within(alert).getByRole('button', { name: 'Try again' }));
        expect(await screen.findByText('Attempt history')).toBeInTheDocument();
    });

    it('does not offer a manual retry inside a retry-waiting job', async () => {
        const user = userEvent.setup();
        vi.mocked(getProcessingJob).mockResolvedValue({ ...jobDetails(12), status: 'RETRY_WAIT' });
        renderPage();
        const buttons = await screen.findAllByRole('button', { name: 'View' });
        await user.click(buttons[1]);
        expect(await screen.findByText('Attempt history')).toBeInTheDocument();
        expect(within(screen.getByRole('dialog')).queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
        expect(retryProcessingJob).not.toHaveBeenCalled();
    });

    it('shows fetch errors with a working retry action', async () => {
        const user = userEvent.setup();
        vi.mocked(listProcessingIssues).mockRejectedValue(new Error('offline'));
        renderPage();
        const alert = await screen.findByRole('alert');
        expect(within(alert).getByText('Unable to load information')).toBeInTheDocument();
        vi.mocked(listProcessingIssues).mockImplementation(async (query) => filteredPage(query));
        await user.click(within(alert).getByRole('button', { name: 'Try again' }));
        expect(await screen.findByText('Document #45')).toBeInTheDocument();
    });
});
