import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { exportOrderExcel } from '@/infra/api/po-automation/orders';
import translations from '../../../../../public/locales/en/common.json';
import { OrderExportButton } from './order-export-button';

vi.mock('@/infra/api/po-automation/orders', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/infra/api/po-automation/orders')>()),
    exportOrderExcel: vi.fn(),
}));

const i18n = i18next.createInstance();
const createUrl = vi.fn(() => 'blob:test-export');
const revokeUrl = vi.fn();
const downloads: string[] = [];
const file = new Blob(['xlsx'], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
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
    downloads.length = 0;
    vi.stubGlobal(
        'URL',
        class extends URL {
            static createObjectURL = createUrl;
            static revokeObjectURL = revokeUrl;
        },
    );
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
        downloads.push(this.download);
    });
});
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

function renderButton() {
    return render(
        <I18nextProvider i18n={i18n}>
            <OrderExportButton orderId={35} poNumber="PO/2026:001" />
            <button type="button">Outside</button>
        </I18nextProvider>,
    );
}

describe('single order export control', () => {
    it('blocks repeat clicks while exporting, then downloads a safely named file and releases it', async () => {
        const user = userEvent.setup();
        let finish!: (file: Blob) => void;
        vi.mocked(exportOrderExcel).mockImplementation(
            () =>
                new Promise((resolve) => {
                    finish = resolve;
                }),
        );
        renderButton();
        await user.click(screen.getByRole('button', { name: 'Export to Excel' }));
        const busy = screen.getByRole('button', { name: 'Exporting…' });
        expect(busy).toBeDisabled();
        expect(busy.closest('.po-order-export')).toHaveAttribute('aria-busy', 'true');
        await user.click(busy);
        expect(exportOrderExcel).toHaveBeenCalledOnce();
        expect(exportOrderExcel).toHaveBeenCalledWith(35, expect.any(AbortSignal));
        await act(async () => finish(file));
        expect(downloads).toEqual(['Purchase-Order-PO_2026_001.xlsx']);
        expect(createUrl).toHaveBeenCalledWith(file);
        expect(screen.getByRole('button', { name: 'Export to Excel' })).toBeEnabled();
        expect(document.querySelector('a[download]')).toBeNull();
        await waitFor(() => expect(revokeUrl).toHaveBeenCalledWith('blob:test-export'), { timeout: 2000 });
    });

    it('shows a dismissible error, supports Escape and outside dismissal, and allows another attempt', async () => {
        const user = userEvent.setup();
        vi.mocked(exportOrderExcel).mockRejectedValue(new Error('private backend details'));
        renderButton();
        await user.click(screen.getByRole('button', { name: 'Export to Excel' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('Unable to export this purchase order.');
        expect(screen.queryByText('private backend details')).not.toBeInTheDocument();
        expect(createUrl).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: 'Dismiss export error' }));
        await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
        expect(screen.getByRole('button', { name: 'Export to Excel' })).toHaveFocus();
        await user.click(screen.getByRole('button', { name: 'Export to Excel' }));
        await screen.findByRole('alert');
        await user.keyboard('{Escape}');
        await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
        await user.click(screen.getByRole('button', { name: 'Export to Excel' }));
        await screen.findByRole('alert');
        await user.click(screen.getByRole('button', { name: 'Outside' }));
        await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
        vi.mocked(exportOrderExcel).mockResolvedValue(file);
        await user.click(screen.getByRole('button', { name: 'Export to Excel' }));
        await waitFor(() => expect(downloads).toHaveLength(1));
        await waitFor(() => expect(revokeUrl).toHaveBeenCalled(), { timeout: 2000 });
    });

    it('cancels an unfinished export when leaving the order', async () => {
        const user = userEvent.setup();
        let finish!: (file: Blob) => void;
        vi.mocked(exportOrderExcel).mockImplementation(
            () =>
                new Promise((resolve) => {
                    finish = resolve;
                }),
        );
        const view = renderButton();
        await user.click(screen.getByRole('button', { name: 'Export to Excel' }));
        const signal = vi.mocked(exportOrderExcel).mock.calls[0][1]!;
        view.unmount();
        expect(signal.aborted).toBe(true);
        await act(async () => finish(file));
        expect(createUrl).not.toHaveBeenCalled();
    });
});
