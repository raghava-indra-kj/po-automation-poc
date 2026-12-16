import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import translations from '../../../../../public/locales/en/common.json';
import type { RequestDetails } from '@/infra/api/po-automation/contracts/requests';
import { RequestDocumentViewer } from './request-document-viewer';

const pdfMock = vi.hoisted(() => ({ fail: false }));
vi.mock('react-pdf', async () => {
    const { useEffect } = await import('react');
    return {
        pdfjs: { GlobalWorkerOptions: {} },
        Document: ({
            children,
            error,
            onLoadSuccess,
            onLoadError,
        }: {
            children: ReactNode;
            error: ReactNode;
            onLoadSuccess: (pdf: { numPages: number }) => void;
            onLoadError: () => void;
        }) => {
            useEffect(() => {
                if (pdfMock.fail) onLoadError();
                else onLoadSuccess({ numPages: 3 });
            }, [onLoadError, onLoadSuccess]);
            return <div>{pdfMock.fail ? error : children}</div>;
        },
        Page: ({ pageNumber, width }: { pageNumber: number; width: number }) => (
            <div data-testid="pdf-page" data-width={width}>
                Rendered page {pageNumber}
            </div>
        ),
    };
});

const testI18n = i18next.createInstance();
beforeAll(async () => {
    await testI18n.init({
        lng: 'en',
        defaultNS: 'common',
        resources: { en: { common: translations } },
        interpolation: { escapeValue: false },
    });
});
beforeEach(() => {
    pdfMock.fail = false;
});

function renderViewer() {
    const request = {
        id: 2,
        reference: 'REQ-7K9M2X8P4Q6D',
        document: { originalFilename: 'order.pdf', mimeType: 'application/pdf', source: 'UPLOAD' },
    } as RequestDetails;
    render(
        <I18nextProvider i18n={testI18n}>
            <RequestDocumentViewer request={request} />
        </I18nextProvider>,
    );
}

describe('PDF document viewer', () => {
    it('navigates pages within document bounds and supports zoom and fit width', async () => {
        const user = userEvent.setup();
        renderViewer();
        expect(await screen.findByText('Page 1 of 3')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Previous Page' })).toBeDisabled();
        await user.click(screen.getByRole('button', { name: 'Next Page' }));
        await user.click(screen.getByRole('button', { name: 'Next Page' }));
        expect(screen.getByText('Rendered page 3')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Next Page' })).toBeDisabled();
        await user.click(screen.getByRole('button', { name: 'Previous Page' }));
        expect(screen.getByText('Rendered page 2')).toBeInTheDocument();
        const initialWidth = Number(screen.getByTestId('pdf-page').getAttribute('data-width'));
        await user.hover(screen.getByRole('button', { name: 'Zoom In' }));
        expect(await screen.findByRole('tooltip')).toHaveTextContent('Zoom In');
        await user.unhover(screen.getByRole('button', { name: 'Zoom In' }));
        await user.click(screen.getByRole('button', { name: 'Zoom In' }));
        expect(Number(screen.getByTestId('pdf-page').getAttribute('data-width'))).toBeGreaterThan(initialWidth);
        await user.click(screen.getByRole('button', { name: 'Fit Width' }));
        expect(screen.getByTestId('pdf-page')).toHaveAttribute('data-width', String(initialWidth));
        expect(screen.getByRole('link', { name: 'Open document in a new tab' })).toHaveAttribute(
            'rel',
            'noopener noreferrer',
        );
    });

    it('allows retrying a failed PDF load', async () => {
        pdfMock.fail = true;
        const user = userEvent.setup();
        renderViewer();
        expect(await screen.findByRole('alert')).toHaveTextContent('The PDF could not be displayed.');
        expect(screen.getByRole('button', { name: 'Next Page' })).toBeDisabled();
        pdfMock.fail = false;
        await user.click(screen.getByRole('button', { name: 'Try Again' }));
        expect(await screen.findByText('Page 1 of 3')).toBeInTheDocument();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
});
