import { useState } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { lookupCustomers, type CustomerScope } from '@/infra/api/po-automation/customers';
import type { POListFilters } from '@/infra/api/po-automation/contracts/list-filters';
import type { RequestStatus } from '@/infra/api/po-automation/contracts/common';
import translations from '../../../../public/locales/en/common.json';
import { POListFiltersButton } from './po-list-filters';

vi.mock('@/infra/api/po-automation/customers', () => ({ lookupCustomers: vi.fn() }));
const i18n = i18next.createInstance();
const applied = vi.fn();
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
    vi.mocked(lookupCustomers).mockImplementation(async (query) => ({
        items: [{ name: query.search ? 'Beta Ltd' : query.page === 2 ? 'Gamma Ltd' : 'Alpha Ltd' }],
        page: query.page || 1,
        pageSize: 20,
        total: 21,
        totalPages: query.search ? 1 : 2,
    }));
});

function renderFilters(
    scope: CustomerScope = 'purchase-orders',
    initial: POListFilters & { status?: RequestStatus } = {},
) {
    function Harness() {
        const [filters, setFilters] = useState(initial);
        return (
            <POListFiltersButton
                scope={scope}
                filters={filters}
                onApply={(next) => {
                    applied(next);
                    setFilters(next);
                }}
            />
        );
    }
    return render(
        <I18nextProvider i18n={i18n}>
            <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
                <Harness />
            </QueryClientProvider>
        </I18nextProvider>,
    );
}

describe('shared right-hand filters drawer', () => {
    it('selects a date from the HeroUI calendar and applies an open-ended ISO date filter', async () => {
        const user = userEvent.setup();
        renderFilters('purchase-orders', { dateFrom: '2026-10-01' });
        await user.click(screen.getByRole('button', { name: /Filters/ }));
        const from = screen.getByRole('group', { name: 'From Date' });
        await user.click(within(from).getByRole('button'));
        await screen.findByRole('grid', { name: /October 2026/ });
        await user.keyboard('{Escape}');
        expect(screen.getByRole('dialog', { name: 'Filters' })).toBeInTheDocument();
        await user.click(within(from).getByRole('button'));
        const october = await screen.findByRole('grid', { name: /October 2026/ });
        // React Aria also adds an offscreen Next button for assistive navigation.
        const calendarHeader = october.parentElement!.querySelector('header')!;
        await user.click(within(calendarHeader).getByRole('button', { name: 'Next' }));
        const calendar = await screen.findByRole('grid', { name: /November 2026/ });
        await user.click(within(calendar).getByRole('button', { name: /November 15, 2026/ }));
        expect(screen.getByRole('dialog', { name: 'Filters' })).toBeInTheDocument();
        expect(applied).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: 'Apply Filters' }));
        expect(applied).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ dateFrom: '2026-11-15', dateTo: undefined }),
        );
    });

    it('validates typed date segments, clears an optional bound and preserves dates after cancellation', async () => {
        const user = userEvent.setup();
        renderFilters('requests', { dateFrom: '2026-10-01', dateTo: '2026-10-15' });
        await user.click(screen.getByRole('button', { name: /Filters/ }));
        const from = screen.getByRole('group', { name: 'From Date' });
        await user.click(within(from).getByRole('spinbutton', { name: /day/i }));
        await user.keyboard('31');
        await user.click(screen.getByRole('button', { name: 'Apply Filters' }));
        expect(screen.getByRole('alert')).toHaveTextContent('From Date must not be after To Date.');
        expect(applied).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: 'Cancel' }));
        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Filters' })).not.toBeInTheDocument());
        await user.click(screen.getByRole('button', { name: /Filters/ }));
        expect(
            within(screen.getByRole('group', { name: 'From Date' })).getByRole('spinbutton', { name: /day/i }),
        ).toHaveAttribute('aria-valuenow', '1');
        const to = screen.getByRole('group', { name: 'To Date' });
        for (const part of ['month', 'day', 'year']) {
            const segment = within(to).getByRole('spinbutton', { name: new RegExp(part, 'i') });
            await user.click(segment);
            for (let digit = 0; digit < 4 && segment.hasAttribute('aria-valuenow'); digit++) {
                await user.keyboard('{Backspace}');
            }
        }
        await user.click(screen.getByRole('button', { name: 'Apply Filters' }));
        expect(applied).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ dateFrom: '2026-10-01', dateTo: undefined }),
        );
    });

    it('keeps changes as drafts, validates ranges, applies them together and returns focus', async () => {
        const user = userEvent.setup();
        renderFilters();
        await user.click(screen.getByRole('button', { name: 'Filters' }));
        const drawer = screen.getByRole('dialog', { name: 'Filters' });
        await user.type(within(drawer).getByLabelText('Minimum'), '25000.01');
        await user.type(within(drawer).getByLabelText('Maximum'), '10000');
        expect(applied).not.toHaveBeenCalled();
        await user.click(within(drawer).getByRole('button', { name: 'Apply Filters' }));
        expect(screen.getByRole('alert')).toHaveTextContent('Minimum must not exceed Maximum.');
        expect(applied).not.toHaveBeenCalled();
        await user.clear(within(drawer).getByLabelText('Maximum'));
        await user.type(within(drawer).getByLabelText('Maximum'), '50000');
        await user.click(within(drawer).getByRole('button', { name: 'Apply Filters' }));
        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Filters' })).not.toBeInTheDocument());
        expect(applied).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ minAmount: '25000.01', maxAmount: '50000' }),
        );
        await waitFor(() => expect(screen.getByRole('button', { name: /Filters/ })).toHaveFocus());
    });

    it('discards changes on Cancel and Escape and restores the applied filters on reopening', async () => {
        const user = userEvent.setup();
        renderFilters('purchase-orders', { minAmount: '10000', customer: 'Selected Customer' });
        await user.click(screen.getByRole('button', { name: /Filters/ }));
        await user.clear(screen.getByLabelText('Minimum'));
        await user.type(screen.getByLabelText('Minimum'), '20000');
        await user.click(screen.getByRole('button', { name: 'Cancel' }));
        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Filters' })).not.toBeInTheDocument());
        await user.click(screen.getByRole('button', { name: /Filters/ }));
        expect(screen.getByLabelText('Minimum')).toHaveValue('10000');
        expect(screen.getByRole('button', { name: 'Customer' })).toHaveTextContent('Selected Customer');
        await user.keyboard('{Escape}');
        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Filters' })).not.toBeInTheDocument());
        expect(applied).not.toHaveBeenCalled();
    });

    it('loads customers on demand, supports pagination and search, and applies an exact selected name', async () => {
        const user = userEvent.setup();
        renderFilters('requests');
        await user.click(screen.getByRole('button', { name: 'Filters' }));
        expect(lookupCustomers).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: 'Customer' }));
        expect(await screen.findByRole('button', { name: 'Alpha Ltd' })).toBeInTheDocument();
        expect(lookupCustomers).toHaveBeenCalledWith(
            { scope: 'requests', search: undefined, page: 1, pageSize: 20 },
            expect.any(AbortSignal),
        );
        await user.click(screen.getByRole('button', { name: 'Load More' }));
        expect(await screen.findByRole('button', { name: 'Gamma Ltd' })).toBeInTheDocument();
        await user.type(screen.getByRole('searchbox', { name: 'Search customers' }), 'Beta');
        expect(await screen.findByRole('button', { name: 'Beta Ltd' })).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Beta Ltd' }));
        await user.click(screen.getByRole('button', { name: 'Apply Filters' }));
        expect(applied).toHaveBeenCalledWith(expect.objectContaining({ customer: 'Beta Ltd' }));
    });

    it('provides a retry for failed lookup without losing the selected customer', async () => {
        const user = userEvent.setup();
        vi.mocked(lookupCustomers).mockRejectedValueOnce(new Error('offline'));
        renderFilters('purchase-orders', { customer: 'Existing Customer' });
        await user.click(screen.getByRole('button', { name: /Filters/ }));
        expect(screen.getByRole('button', { name: 'Customer' })).toHaveTextContent('Existing Customer');
        await user.click(screen.getByRole('button', { name: 'Customer' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load customers.');
        await user.click(screen.getByRole('button', { name: 'Try Again' }));
        expect(await screen.findByRole('button', { name: 'Alpha Ltd' })).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Alpha Ltd' }));
        await user.click(screen.getByRole('button', { name: 'Apply Filters' }));
        expect(applied).toHaveBeenCalledWith(expect.objectContaining({ customer: 'Alpha Ltd' }));
    });

    it('clears the common filters and request status together', async () => {
        const user = userEvent.setup();
        renderFilters('requests', {
            customer: 'Existing Customer',
            dateFrom: '2026-10-01',
            dateTo: '2026-10-31',
            minAmount: '0',
            maxAmount: '50000',
            status: 'ACCEPTED',
        });
        await user.click(screen.getByRole('button', { name: /Filters/ }));
        await user.click(screen.getByRole('button', { name: 'Clear Filters' }));
        expect(applied).toHaveBeenCalledExactlyOnceWith({
            customer: undefined,
            dateFrom: undefined,
            dateTo: undefined,
            minAmount: undefined,
            maxAmount: undefined,
            status: undefined,
        });
        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Filters' })).not.toBeInTheDocument());
        expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument();
    });
});
