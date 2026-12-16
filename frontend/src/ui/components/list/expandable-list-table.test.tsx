import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrderDetails } from '@/infra/api/po-automation/contracts/orders';
import { getOrder } from '@/infra/api/po-automation/orders';
import translations from '../../../../public/locales/en/common.json';
import { ExpandableListTable } from './expandable-list-table';
import { ListRowAction } from './list-row-action';

vi.mock('@/infra/api/po-automation/orders', () => ({ getOrder: vi.fn() }));
vi.mock('@/infra/api/po-automation/requests', () => ({ getRequest: vi.fn() }));

const testI18n = i18next.createInstance();
beforeAll(async () => {
    await testI18n.init({
        lng: 'en',
        defaultNS: 'common',
        fallbackLng: 'en',
        resources: { en: { common: translations } },
        interpolation: { escapeValue: false },
    });
});

beforeEach(() => {
    vi.mocked(getOrder).mockReset();
    vi.mocked(getOrder).mockResolvedValue({
        po: {
            items: [
                {
                    lineNumber: 1,
                    description: 'Hair Color Cream',
                    quantity: '25.000',
                    uom: 'pieces',
                    unitPrice: '245.0000',
                    lineAmount: '6125.00',
                },
            ],
        },
        productImages: {},
    } as unknown as OrderDetails);
});

function renderList() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    return render(
        <I18nextProvider i18n={testI18n}>
            <QueryClientProvider client={client}>
                <MemoryRouter initialEntries={['/']}>
                    <Routes>
                        <Route
                            path="/"
                            element={
                                <ExpandableListTable
                                    kind="orders"
                                    label="Orders"
                                    isLoading={false}
                                    emptyTitle="No orders"
                                    onPageChange={() => undefined}
                                    columns={[
                                        { id: 'po', label: 'PO' },
                                        { id: 'items', label: 'Items', isItemCount: true },
                                        { id: 'action', label: 'Action' },
                                    ]}
                                    rows={[
                                        {
                                            id: 7,
                                            label: 'Velvet Roots',
                                            itemCount: 1,
                                            cells: [
                                                <Link key="po" to="/purchase-orders/7">
                                                    VRB-PO-1047
                                                </Link>,
                                                null,
                                                <ListRowAction key="action" to="/purchase-orders/7" label="View" />,
                                            ],
                                        },
                                    ]}
                                />
                            }
                        />
                        <Route path="/purchase-orders/7" element={<p>Order page reached</p>} />
                    </Routes>
                </MemoryRouter>
            </QueryClientProvider>
        </I18nextProvider>,
    );
}

describe('expandable list rows', () => {
    it('expands when the row itself is clicked', async () => {
        const user = userEvent.setup();
        renderList();

        await user.click(screen.getAllByRole('gridcell')[0]);

        expect(await screen.findByText('Hair Color Cream')).toBeVisible();
    });

    it('toggles once when the item count is clicked', async () => {
        const user = userEvent.setup();
        renderList();

        await user.click(screen.getByRole('button', { name: /1 item/ }));

        expect(await screen.findByText('Hair Color Cream')).toBeVisible();
    });

    it('opens the order without expanding the row when the View action is clicked', async () => {
        const user = userEvent.setup();
        renderList();

        await user.click(screen.getByRole('link', { name: 'View' }));

        expect(await screen.findByText('Order page reached')).toBeVisible();
        expect(getOrder).not.toHaveBeenCalled();
    });

    it('opens the order without expanding the row when the PO number is clicked', async () => {
        const user = userEvent.setup();
        renderList();

        await user.click(screen.getByRole('link', { name: 'VRB-PO-1047' }));

        await waitFor(() => expect(screen.getByText('Order page reached')).toBeVisible());
        expect(getOrder).not.toHaveBeenCalled();
    });
});
