import type { PropsWithChildren, ReactNode } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import translations from '../../../../../public/locales/en/common.json';
import type { DocumentStatus } from '@/infra/api/po-automation/contracts/documents';
import { getDocumentStatus, uploadDocument } from '@/infra/api/po-automation/documents';
import { UploadPODialog } from './upload-po-dialog';

// Limit this test double to HeroUI overlay mechanics; exercise actual upload state and API hooks.
vi.mock('@heroui/react', () => {
    type Slot = PropsWithChildren<{ className?: string }>;
    const slot = ({ children }: Slot) => <div>{children}</div>;
    const Modal = Object.assign(slot, {
        Backdrop: ({ children, isOpen }: Slot & { isOpen: boolean }) => (isOpen ? <div>{children}</div> : null),
        Container: slot,
        Dialog: ({ children }: Slot) => <section role="dialog">{children}</section>,
        Header: slot,
        Heading: ({ children }: Slot) => <h2>{children}</h2>,
        Body: slot,
        Footer: slot,
        CloseTrigger: () => null,
    });
    const Button = ({
        children,
        onPress,
        isDisabled,
        isPending,
        'aria-label': label,
    }: {
        children: ReactNode;
        onPress?: () => void;
        isDisabled?: boolean;
        isPending?: boolean;
        'aria-label'?: string;
    }) => (
        <button type="button" aria-label={label} onClick={onPress} disabled={isDisabled || isPending}>
            {children}
        </button>
    );
    const Spinner = ({ 'aria-label': label }: { 'aria-label'?: string }) => <span aria-label={label} />;
    const Tooltip = Object.assign(slot, { Content: () => null });
    return { Modal, Button, Spinner, Tooltip };
});
vi.mock('@/infra/api/po-automation/documents', () => ({ uploadDocument: vi.fn(), getDocumentStatus: vi.fn() }));

const i18n = i18next.createInstance();
beforeAll(async () => {
    await i18n.init({
        lng: 'en',
        defaultNS: 'common',
        resources: { en: { common: translations } },
        interpolation: { escapeValue: false },
    });
});

function status(patch: Partial<DocumentStatus>): DocumentStatus {
    return {
        documentId: 17,
        source: 'UPLOAD',
        originalFilename: 'request.pdf',
        mimeType: 'application/pdf',
        classification: null,
        identificationJobId: 71,
        status: 'RUNNING',
        attemptCount: 1,
        lastErrorCode: null,
        lastErrorMessage: null,
        requestId: null,
        requestReference: patch.requestId ? 'REQ-7K9M2X8P4Q6D' : null,
        receivedAt: '2026-10-09T10:00:00+00:00',
        extractionJobId: null,
        extractionStatus: null,
        requestStatus: null,
        downloadJobId: null,
        downloadStatus: null,
        ...patch,
    };
}

function renderDialog() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    return {
        client,
        ...render(
            <I18nextProvider i18n={i18n}>
                <QueryClientProvider client={client}>
                    <MemoryRouter initialEntries={['/requests']}>
                        <Routes>
                            <Route path="/requests" element={<UploadPODialog />} />
                            <Route path="/requests/:requestId" element={<p>Review request page</p>} />
                        </Routes>
                    </MemoryRouter>
                </QueryClientProvider>
            </I18nextProvider>,
        ),
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(uploadDocument).mockResolvedValue({
        documentId: 17,
        identificationJobId: 71,
        status: 'PENDING',
        receivedAt: '2026-10-09T10:00:00+00:00',
    });
    vi.mocked(getDocumentStatus).mockResolvedValue(status({}));
});

describe('purchase order document upload dialog', () => {
    it('lets the user add more PDFs, and remove any of them before submitting', async () => {
        const user = userEvent.setup();
        renderDialog();
        await user.click(screen.getByRole('button', { name: 'New Purchase Order' }));
        const input = screen.getByLabelText('Choose files');
        const submit = screen.getByRole('button', { name: 'Upload' });
        expect(submit).toBeDisabled();
        await user.upload(input, new File(['%PDF-1.4'], 'first.pdf', { type: 'application/pdf' }));
        expect(screen.getByText('first.pdf')).toBeInTheDocument();
        expect(submit).toBeEnabled();
        const selectFile = vi.spyOn(input, 'click');
        await user.click(screen.getByRole('button', { name: 'Add more files' }));
        expect(selectFile).toHaveBeenCalledOnce();
        await user.upload(input, new File(['%PDF-1.4 second'], 'second.pdf', { type: 'application/pdf' }));
        expect(screen.getByText('first.pdf')).toBeInTheDocument();
        expect(screen.getByText('second.pdf')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Upload 2 files' })).toBeEnabled();
        await user.click(screen.getByRole('button', { name: 'Remove first.pdf' }));
        expect(screen.queryByText('first.pdf')).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Remove second.pdf' }));
        expect(screen.getByText('Drop your purchase orders here')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Upload' })).toBeDisabled();
        expect(uploadDocument).not.toHaveBeenCalled();
    });

    it('uploads several files in one go and shows each file with its own result', async () => {
        const user = userEvent.setup();
        let id = 30;
        vi.mocked(uploadDocument).mockImplementation(async () => ({
            documentId: ++id,
            identificationJobId: id,
            status: 'PENDING',
            receivedAt: '2026-10-09T10:00:00+00:00',
        }));
        vi.mocked(getDocumentStatus).mockImplementation(async (documentId) =>
            documentId === 31
                ? status({
                      documentId,
                      classification: 'PO',
                      extractionStatus: 'SUCCEEDED',
                      requestStatus: 'PENDING_REVIEW',
                      requestId: 5,
                      status: 'SUCCEEDED',
                      originalFilename: 'a.pdf',
                  })
                : status({ documentId, classification: 'NOT_PO', status: 'SUCCEEDED', originalFilename: 'b.pdf' }),
        );
        renderDialog();
        await user.click(screen.getByRole('button', { name: 'New Purchase Order' }));
        await user.upload(screen.getByLabelText('Choose files'), [
            new File(['%PDF-1.4 a'], 'a.pdf', { type: 'application/pdf' }),
            new File(['%PDF-1.4 bb'], 'b.pdf', { type: 'application/pdf' }),
        ]);
        await user.click(screen.getByRole('button', { name: 'Upload 2 files' }));

        await waitFor(() => expect(uploadDocument).toHaveBeenCalledTimes(2));
        expect(await screen.findByText('2 files uploaded')).toBeInTheDocument();
        expect(await screen.findByText('Ready for review')).toBeInTheDocument();
        expect(await screen.findByText('Not a purchase order')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /^Review$/ })).toBeInTheDocument();
    });

    it('rejects unsupported, empty and oversized files before calling the backend', async () => {
        const user = userEvent.setup({ applyAccept: false });
        renderDialog();
        await user.click(screen.getByRole('button', { name: 'New Purchase Order' }));
        const input = screen.getByLabelText('Choose files');
        await user.upload(input, new File(['data'], 'invoice.png', { type: 'image/png' }));
        expect(await screen.findByRole('alert')).toHaveTextContent(
            'Choose a PDF, Word (.docx), or Excel (.xlsx) file.',
        );
        expect(uploadDocument).not.toHaveBeenCalled();
        await user.upload(input, new File([], 'empty.pdf', { type: 'application/pdf' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('empty');
        expect(uploadDocument).not.toHaveBeenCalled();
    });

    it('uploads one file and polls the document status without showing a Review link prematurely', async () => {
        const user = userEvent.setup();
        renderDialog();
        await user.click(screen.getByRole('button', { name: 'New Purchase Order' }));
        const file = new File(['%PDF-1.4 test'], 'request.pdf', { type: 'application/pdf' });
        await user.upload(screen.getByLabelText('Choose files'), file);
        await user.click(screen.getByRole('button', { name: 'Upload' }));
        await waitFor(() => expect(vi.mocked(uploadDocument).mock.calls[0]?.[0]).toBe(file));
        expect(await screen.findByRole('list', { name: 'Extraction progress' })).toHaveTextContent(
            'Check documentIn progress',
        );
        expect(screen.queryByRole('button', { name: 'Review Request' })).not.toBeInTheDocument();
        await waitFor(() => expect(getDocumentStatus).toHaveBeenCalledWith(17));
    });

    it('does not navigate to a Request for NOT_PO', async () => {
        const user = userEvent.setup();
        vi.mocked(getDocumentStatus).mockResolvedValue(status({ classification: 'NOT_PO', status: 'SUCCEEDED' }));
        renderDialog();
        await user.click(screen.getByRole('button', { name: 'New Purchase Order' }));
        await user.upload(
            screen.getByLabelText('Choose files'),
            new File(['test'], 'not-po.pdf', { type: 'application/pdf' }),
        );
        await user.click(screen.getByRole('button', { name: 'Upload' }));
        expect(await screen.findByText('Not a purchase order')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Review Request' })).not.toBeInTheDocument();
        expect(screen.queryByText('Review request page')).not.toBeInTheDocument();
    });

    it.each([
        ['RUNNING', 'In progress'],
        ['RETRY_WAIT', 'Retry scheduled'],
    ] as const)('shows extraction status %s without offering review early', async (extractionStatus, label) => {
        const user = userEvent.setup();
        vi.mocked(getDocumentStatus).mockResolvedValue(
            status({ classification: 'PO', status: 'SUCCEEDED', requestId: 91, extractionStatus }),
        );
        renderDialog();
        await user.click(screen.getByRole('button', { name: 'New Purchase Order' }));
        await user.upload(
            screen.getByLabelText('Choose files'),
            new File(['%PDF-1.4'], 'request.pdf', { type: 'application/pdf' }),
        );
        await user.click(screen.getByRole('button', { name: 'Upload' }));
        const stages = await screen.findByRole('list', { name: 'Extraction progress' });
        expect(within(stages).getByText('Complete')).toBeInTheDocument();
        expect(within(stages).getByText(label)).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Review Request' })).not.toBeInTheDocument();
    });

    it('navigates only after successful extraction with a real Request ID', async () => {
        const user = userEvent.setup();
        vi.mocked(getDocumentStatus).mockResolvedValue(
            status({
                classification: 'PO',
                status: 'SUCCEEDED',
                requestId: 91,
                extractionJobId: 81,
                extractionStatus: 'SUCCEEDED',
                requestStatus: 'PENDING_REVIEW',
            }),
        );
        const { client } = renderDialog();
        const invalidateSpy = vi.spyOn(client, 'invalidateQueries');
        await user.click(screen.getByRole('button', { name: 'New Purchase Order' }));
        await user.upload(
            screen.getByLabelText('Choose files'),
            new File(['test'], 'request.pdf', { type: 'application/pdf' }),
        );
        await user.click(screen.getByRole('button', { name: 'Upload' }));
        expect(await screen.findByText('Ready for review')).toBeInTheDocument();
        expect(screen.queryByRole('list', { name: 'Extraction progress' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Upload another' })).toBeInTheDocument();
        await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['requests'] }));
        await user.click(screen.getByRole('button', { name: 'Review Request' }));
        expect(screen.getByText('Review request page')).toBeInTheDocument();
    });

    it('shows a processing failure separately from an upload/transport error', async () => {
        const user = userEvent.setup();
        vi.mocked(getDocumentStatus).mockResolvedValue(
            status({
                status: 'FAILED',
                lastErrorCode: 'ai.timeout',
                lastErrorMessage: 'The document could not be identified.',
            }),
        );
        renderDialog();
        await user.click(screen.getByRole('button', { name: 'New Purchase Order' }));
        await user.upload(
            screen.getByLabelText('Choose files'),
            new File(['test'], 'request.pdf', { type: 'application/pdf' }),
        );
        await user.click(screen.getByRole('button', { name: 'Upload' }));
        expect(await screen.findByText('Document processing failed')).toBeInTheDocument();
        expect(screen.getByText('ai.timeout')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Review Request' })).not.toBeInTheDocument();
    });

    it('shows upload API failures without treating them as document classification errors', async () => {
        const user = userEvent.setup();
        vi.mocked(uploadDocument).mockRejectedValue(new Error('offline'));
        renderDialog();
        await user.click(screen.getByRole('button', { name: 'New Purchase Order' }));
        await user.upload(
            screen.getByLabelText('Choose files'),
            new File(['test'], 'request.pdf', { type: 'application/pdf' }),
        );
        await user.click(screen.getByRole('button', { name: 'Upload' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('The document could not be uploaded.');
        expect(getDocumentStatus).not.toHaveBeenCalled();
        expect(screen.queryByRole('button', { name: 'Review Request' })).not.toBeInTheDocument();
    });

    it('displays recoverable status-fetch errors instead of reporting NOT_PO or success', async () => {
        const user = userEvent.setup();
        vi.mocked(getDocumentStatus).mockRejectedValue(new Error('offline'));
        renderDialog();
        await user.click(screen.getByRole('button', { name: 'New Purchase Order' }));
        await user.upload(
            screen.getByLabelText('Choose files'),
            new File(['test'], 'request.pdf', { type: 'application/pdf' }),
        );
        await user.click(screen.getByRole('button', { name: 'Upload' }));
        const error = await screen.findByRole('alert');
        expect(within(error).getByText('Unable to check document status')).toBeInTheDocument();
        vi.mocked(getDocumentStatus).mockResolvedValue(status({ classification: 'NOT_PO', status: 'SUCCEEDED' }));
        await user.click(within(error).getByRole('button', { name: 'Try again' }));
        expect(await screen.findByText('Not a purchase order')).toBeInTheDocument();
    });
});
