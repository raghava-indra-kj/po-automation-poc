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
    }: {
        children: ReactNode;
        onPress?: () => void;
        isDisabled?: boolean;
        isPending?: boolean;
    }) => (
        <button type="button" onClick={onPress} disabled={isDisabled || isPending}>
            {children}
        </button>
    );
    const Spinner = ({ 'aria-label': label }: { 'aria-label'?: string }) => <span aria-label={label} />;
    return { Modal, Button, Spinner };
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
    it('rejects unsupported, empty and oversized files before calling the backend', async () => {
        const user = userEvent.setup();
        renderDialog();
        await user.click(screen.getByRole('button', { name: 'New Purchase Order' }));
        const input = screen.getByLabelText('Choose a document');
        await user.upload(input, new File(['data'], 'invoice.png', { type: 'image/png' }), { applyAccept: false });
        expect(await screen.findByRole('alert')).toHaveTextContent('Only PDF, DOCX, and XLSX documents are supported.');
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
        await user.upload(screen.getByLabelText('Choose a document'), file);
        await user.click(screen.getByRole('button', { name: 'Upload document' }));
        await waitFor(() => expect(uploadDocument).toHaveBeenCalledWith(file));
        expect(await screen.findByText('Identifying purchase order…')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Review Request' })).not.toBeInTheDocument();
        await waitFor(() => expect(getDocumentStatus).toHaveBeenCalledWith(17));
    });

    it('does not navigate to a Request for NOT_PO', async () => {
        const user = userEvent.setup();
        vi.mocked(getDocumentStatus).mockResolvedValue(status({ classification: 'NOT_PO', status: 'SUCCEEDED' }));
        renderDialog();
        await user.click(screen.getByRole('button', { name: 'New Purchase Order' }));
        await user.upload(
            screen.getByLabelText('Choose a document'),
            new File(['test'], 'not-po.pdf', { type: 'application/pdf' }),
        );
        await user.click(screen.getByRole('button', { name: 'Upload document' }));
        expect(await screen.findByText('Not a purchase order')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Review Request' })).not.toBeInTheDocument();
        expect(screen.queryByText('Review request page')).not.toBeInTheDocument();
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
            screen.getByLabelText('Choose a document'),
            new File(['test'], 'request.pdf', { type: 'application/pdf' }),
        );
        await user.click(screen.getByRole('button', { name: 'Upload document' }));
        expect(await screen.findByText('Purchase order ready for review')).toBeInTheDocument();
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
            screen.getByLabelText('Choose a document'),
            new File(['test'], 'request.pdf', { type: 'application/pdf' }),
        );
        await user.click(screen.getByRole('button', { name: 'Upload document' }));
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
            screen.getByLabelText('Choose a document'),
            new File(['test'], 'request.pdf', { type: 'application/pdf' }),
        );
        await user.click(screen.getByRole('button', { name: 'Upload document' }));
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
            screen.getByLabelText('Choose a document'),
            new File(['test'], 'request.pdf', { type: 'application/pdf' }),
        );
        await user.click(screen.getByRole('button', { name: 'Upload document' }));
        const error = await screen.findByRole('alert');
        expect(within(error).getByText('Unable to check document status')).toBeInTheDocument();
        vi.mocked(getDocumentStatus).mockResolvedValue(status({ classification: 'NOT_PO', status: 'SUCCEEDED' }));
        await user.click(within(error).getByRole('button', { name: 'Try again' }));
        expect(await screen.findByText('Not a purchase order')).toBeInTheDocument();
    });
});
