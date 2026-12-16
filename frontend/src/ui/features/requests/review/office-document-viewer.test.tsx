import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest';
import translations from '../../../../../public/locales/en/common.json';
import type { RequestDetails } from '@/infra/api/po-automation/contracts/requests';
import OfficeDocumentViewer from './office-document-viewer';
import { readExcelPreview, readWordPreview } from './office-document-parser';

vi.mock('./office-document-parser', () => ({ readExcelPreview: vi.fn(), readWordPreview: vi.fn() }));
const i18n = i18next.createInstance();
beforeAll(async () => {
    await i18n.init({ lng: 'en', resources: { en: { common: translations } }, interpolation: { escapeValue: false } });
});
afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
});
function show(extension: string) {
    vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({ ok: true, headers: new Headers(), arrayBuffer: async () => new ArrayBuffer(4) }),
    );
    const request = {
        reference: 'REQ-7K9M2X8P4Q6D',
        document: { originalFilename: `order.${extension}` },
    } as RequestDetails;
    render(
        <I18nextProvider i18n={i18n}>
            <OfficeDocumentViewer request={request} showFilename />
        </I18nextProvider>,
    );
}
describe('Office source preview', () => {
    it('isolates Word content in a script-free frame and offers the original file', async () => {
        vi.mocked(readWordPreview).mockResolvedValue('<p>Purchase order</p>');
        show('docx');
        await waitFor(() => expect(document.querySelector('iframe')).toBeInTheDocument());
        const frame = document.querySelector('iframe');
        expect(frame).toHaveAttribute('sandbox', '');
        expect(frame).toHaveAttribute('srcdoc', '<p>Purchase order</p>');
        expect(screen.getByRole('link', { name: 'Download original file' })).toHaveAttribute('download');
        expect(screen.queryByRole('button', { name: 'Next Page' })).not.toBeInTheDocument();
    });
    it('switches Excel sheets and displays cell content as text', async () => {
        const cell = (text: string) => ({ text, colSpan: 1, rowSpan: 1, style: {} });
        vi.mocked(readExcelPreview).mockResolvedValue([
            { name: 'Order', widths: [100], rows: [{ cells: [cell('<script>example</script>')] }] },
            { name: 'Delivery', widths: [100], rows: [{ cells: [cell('Monday')] }] },
        ]);
        show('xlsx');
        expect(await screen.findByText('<script>example</script>')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Delivery' }));
        expect(screen.getByText('Monday')).toBeInTheDocument();
        expect(screen.queryByText('<script>example</script>')).not.toBeInTheDocument();
    });
    it('allows retrying a preview failure', async () => {
        vi.mocked(readWordPreview)
            .mockRejectedValueOnce(new Error('untrusted parser message'))
            .mockResolvedValueOnce('<p>Order</p>');
        show('docx');
        expect(await screen.findByRole('alert')).not.toHaveTextContent('untrusted');
        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
        await waitFor(() => expect(document.querySelector('iframe')).toHaveAttribute('srcdoc', '<p>Order</p>'));
    });
});
