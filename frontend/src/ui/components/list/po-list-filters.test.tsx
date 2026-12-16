import { useState } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { lookupCustomers, type CustomerScope } from '@/infra/api/po-automation/customers';
import type { POListFilters } from '@/infra/api/po-automation/contracts/list-filters';
import type { RequestStatus } from '@/infra/api/po-automation/contracts/common';
import translations from '../../../../public/locales/en/common.json';
import { POListFiltersButton } from './po-list-filters';
import { POListFilterToolbar } from './po-list-filter-toolbar';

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
    quick = false,
) {
    function Harness() {
        const [filters, setFilters] = useState(initial);
        const Component = quick ? POListFilterToolbar : POListFiltersButton;
        return (
            <Component
                search={<input aria-label="Search orders" />}
                actions={<button type="button">Upload</button>}
                scope={scope}
                filters={filters}
                onApply={(next) => {
                    applied(next);
                    setFilters((previous) => ({ ...previous, ...next }));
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
    it('selects a complete range from the HeroUI calendar without applying until confirmed', async () => {
        const user = userEvent.setup();
        renderFilters('purchase-orders', { dateFrom: '2026-10-01', dateTo: '2026-10-15' });
        await user.click(screen.getByRole('button', { name: /Advanced Filters/ }));
        await user.click(screen.getByRole('button', { name: /Choose PO date range/ }));
        const october = await screen.findByRole('grid', { name: /October 2026/ });
        await user.click(within(october).getByRole('button', { name: /October 5, 2026/ }));
        expect(applied).not.toHaveBeenCalled();
        await user.click(within(october).getByRole('button', { name: /October 20, 2026/ }));
        expect(screen.getByRole('dialog', { name: 'Advanced Filters' })).toBeInTheDocument();
        expect(applied).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: 'Apply Filters' }));
        expect(applied).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ dateFrom: '2026-10-05', dateTo: '2026-10-20' }),
        );
    });

    it('preserves bookmarked one-sided dates and clears both bounds explicitly', async () => {
        const user = userEvent.setup();
        renderFilters('requests', { dateFrom: '2026-10-01' });
        await user.click(screen.getByRole('button', { name: /Advanced Filters/ }));
        expect(screen.getByText('From Date: 2026-10-01')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Apply Filters' }));
        expect(applied).toHaveBeenLastCalledWith(
            expect.objectContaining({ dateFrom: '2026-10-01', dateTo: undefined }),
        );
        await user.click(screen.getByRole('button', { name: /Advanced Filters/ }));
        await user.click(screen.getByRole('button', { name: 'Clear PO date range' }));
        await user.click(screen.getByRole('button', { name: 'Apply Filters' }));
        expect(applied).toHaveBeenLastCalledWith(expect.objectContaining({ dateFrom: undefined, dateTo: undefined }));
    });

    it('keeps changes as drafts, validates ranges, applies them together and returns focus', async () => {
        const user = userEvent.setup();
        renderFilters();
        await user.click(screen.getByRole('button', { name: 'Advanced Filters' }));
        const drawer = screen.getByRole('dialog', { name: 'Advanced Filters' });
        await user.type(within(drawer).getByLabelText('Minimum'), '25000.01');
        await user.type(within(drawer).getByLabelText('Maximum'), '10000');
        expect(applied).not.toHaveBeenCalled();
        await user.click(within(drawer).getByRole('button', { name: 'Apply Filters' }));
        expect(screen.getByRole('alert')).toHaveTextContent('Minimum must not exceed Maximum.');
        expect(applied).not.toHaveBeenCalled();
        await user.clear(within(drawer).getByLabelText('Maximum'));
        await user.type(within(drawer).getByLabelText('Maximum'), '50000');
        await user.click(within(drawer).getByRole('button', { name: 'Apply Filters' }));
        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Advanced Filters' })).not.toBeInTheDocument());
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
        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Advanced Filters' })).not.toBeInTheDocument());
        await user.click(screen.getByRole('button', { name: /Filters/ }));
        expect(screen.getByLabelText('Minimum')).toHaveValue('10000');
        expect(screen.getByRole('button', { name: 'Customer' })).toHaveTextContent('Selected Customer');
        await user.keyboard('{Escape}');
        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Advanced Filters' })).not.toBeInTheDocument());
        expect(applied).not.toHaveBeenCalled();
    });

    it('loads customers on demand, supports pagination and search, and applies an exact selected name', async () => {
        const user = userEvent.setup();
        renderFilters('requests');
        await user.click(screen.getByRole('button', { name: 'Advanced Filters' }));
        expect(lookupCustomers).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: 'Customer' }));
        // The option list re-renders as lookups settle, so each step queries again instead of keeping a button.
        await waitFor(() => expect(screen.getByRole('button', { name: 'Alpha Ltd' })).toBeInTheDocument());
        expect(lookupCustomers).toHaveBeenCalledWith(
            { scope: 'requests', search: undefined, page: 1, pageSize: 20 },
            expect.any(AbortSignal),
        );
        await user.click(screen.getByRole('button', { name: 'Load More' }));
        await waitFor(() => expect(screen.getByRole('button', { name: 'Gamma Ltd' })).toBeInTheDocument());
        await user.type(screen.getByRole('searchbox', { name: 'Search customers' }), 'Beta');
        // The list is replaced when the debounced search settles; wait for the final lookup before clicking.
        await waitFor(() =>
            expect(lookupCustomers).toHaveBeenLastCalledWith(
                expect.objectContaining({ search: 'Beta' }),
                expect.any(AbortSignal),
            ),
        );
        await waitFor(() => expect(screen.getByRole('button', { name: 'Beta Ltd' })).toBeInTheDocument());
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
        // Query again on each attempt: the list can be re-rendered right after the retry resolves.
        await waitFor(() => expect(screen.getByRole('button', { name: 'Alpha Ltd' })).toBeInTheDocument());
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
            source: undefined,
        });
        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Advanced Filters' })).not.toBeInTheDocument());
        expect(screen.getByRole('button', { name: 'Advanced Filters' })).toBeInTheDocument();
    });
});

describe('quick filters and drawer share the applied state', () => {
    it('lets users type custom dates in the popup and apply the complete range', async () => {
        const user = userEvent.setup();
        renderFilters('requests', { dateFrom: '2026-10-01', dateTo: '2026-10-25' }, true);
        await user.click(screen.getByRole('button', { name: /Choose PO date range/ }));
        await user.click(screen.getByRole('button', { name: 'Custom Range' }));
        const startDay = screen.getAllByRole('spinbutton', { name: /day/i })[0];
        await user.click(startDay);
        await user.keyboard('12');
        expect(applied).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: 'Apply Dates' }));
        expect(applied).toHaveBeenCalledExactlyOnceWith({ dateFrom: '2026-10-12', dateTo: '2026-10-25' });
    });
    it('applies a customer immediately, reflects it in the drawer, and clears it through the lookup', async () => {
        const user = userEvent.setup();
        renderFilters('purchase-orders', { minAmount: '100' }, true);
        expect(lookupCustomers).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: 'Customer' }));
        await user.click(await screen.findByRole('button', { name: 'Alpha Ltd' }));
        expect(applied).toHaveBeenLastCalledWith({ customer: 'Alpha Ltd' });
        await user.click(screen.getByRole('button', { name: /Advanced Filters/ }));
        const drawer = screen.getByRole('dialog', { name: 'Advanced Filters' });
        expect(within(drawer).getByRole('button', { name: 'Customer' })).toHaveTextContent('Alpha Ltd');
        expect(within(drawer).getByLabelText('Minimum')).toHaveValue('100');
        await user.click(within(drawer).getByRole('button', { name: 'Cancel' }));
        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Advanced Filters' })).not.toBeInTheDocument());
        await user.click(screen.getByRole('button', { name: 'Customer' }));
        await user.click(screen.getByRole('button', { name: 'All Customers' }));
        expect(applied).toHaveBeenLastCalledWith({ customer: undefined });
        expect(screen.getByRole('button', { name: 'Advanced Filters, 1 active' })).toBeInTheDocument();
    });

    it('applies only a complete valid quick range and clears both dates without changing the customer', async () => {
        const user = userEvent.setup();
        renderFilters('requests', { dateFrom: '2026-10-01', dateTo: '2026-10-15', customer: 'Alpha Ltd' }, true);
        await user.click(screen.getByRole('button', { name: /Choose PO date range/ }));
        const october = await screen.findByRole('grid', { name: /October 2026/ });
        await user.click(within(october).getByRole('button', { name: /October 5, 2026/ }));
        expect(applied).not.toHaveBeenCalled();
        await user.click(within(october).getByRole('button', { name: /October 20, 2026/ }));
        expect(applied).toHaveBeenCalledExactlyOnceWith({ dateFrom: '2026-10-05', dateTo: '2026-10-20' });
        await user.click(screen.getByRole('button', { name: 'Clear PO date range' }));
        expect(applied).toHaveBeenLastCalledWith({ dateFrom: undefined, dateTo: undefined });
        expect(screen.getByRole('button', { name: 'Customer' })).toHaveTextContent('Alpha Ltd');
    });

    it('rejects invalid and incomplete typed ranges and restores the saved range after Cancel', async () => {
        const user = userEvent.setup();
        renderFilters('requests', { dateFrom: '2026-10-01', dateTo: '2026-10-15' });
        await user.click(screen.getByRole('button', { name: /Advanced Filters/ }));
        await user.click(screen.getAllByRole('spinbutton', { name: /day/i })[0]);
        await user.keyboard('31');
        await user.click(screen.getByRole('button', { name: 'Apply Filters' }));
        expect(screen.getByRole('alert')).toHaveTextContent('Choose a complete date range');
        expect(applied).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: 'Cancel' }));
        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Advanced Filters' })).not.toBeInTheDocument());
        await user.click(screen.getByRole('button', { name: /Advanced Filters/ }));
        expect(screen.getAllByRole('spinbutton', { name: /day/i })[0]).toHaveAttribute('aria-valuenow', '1');
        await user.click(screen.getAllByRole('spinbutton', { name: /day/i })[1]);
        await user.keyboard('{Backspace}{Backspace}');
        await user.click(screen.getByRole('button', { name: 'Apply Filters' }));
        expect(screen.getByRole('alert')).toHaveTextContent('Choose a complete date range');
        expect(applied).not.toHaveBeenCalled();
    });
});

describe('PO date labels and presets', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(2026, 9, 15, 12));
    });
    afterEach(() => vi.useRealTimers());

    it.each<CustomerScope>(['purchase-orders', 'requests'])(
        'labels, selects and clears a quick preset on %s',
        async (scope) => {
            const user = userEvent.setup();
            renderFilters(scope, { customer: 'Alpha Ltd', minAmount: '100' }, true);
            const trigger = screen.getByRole('button', { name: /Choose PO date range: All dates/ });
            expect(trigger).toHaveTextContent('PO Date');
            await user.click(trigger);
            await waitFor(() =>
                expect(screen.getByText('Filters by the date shown on the purchase order.')).toBeVisible(),
            );
            await user.click(screen.getByRole('button', { name: 'This Month' }));
            expect(applied).toHaveBeenCalledExactlyOnceWith({ dateFrom: '2026-10-01', dateTo: '2026-10-31' });
            expect(screen.queryByRole('group', { name: 'Quick date selections' })).not.toBeInTheDocument();
            const selected = screen.getByRole('button', { name: /Choose PO date range:.*Oct 2026/ });
            expect(selected).toHaveTextContent('PO Date');
            await user.click(selected);
            expect(screen.getByRole('button', { name: 'This Month' })).toHaveAttribute('aria-pressed', 'true');
            await user.click(screen.getByRole('button', { name: 'Clear Dates' }));
            expect(applied).toHaveBeenLastCalledWith({ dateFrom: undefined, dateTo: undefined });
            expect(screen.getByRole('button', { name: /Choose PO date range: All dates/ })).toBeInTheDocument();
            expect(screen.getByRole('button', { name: 'Customer' })).toHaveTextContent('Alpha Ltd');
            expect(screen.getByRole('button', { name: 'Advanced Filters, 2 active' })).toBeInTheDocument();
        },
    );

    it('keeps a drawer preset as a draft, discards on Cancel, and applies only on Apply Filters', async () => {
        const user = userEvent.setup();
        renderFilters('requests', { dateFrom: '2026-10-01', dateTo: '2026-10-15', minAmount: '100' });
        await user.click(screen.getByRole('button', { name: /Advanced Filters/ }));
        await user.click(screen.getByRole('button', { name: /Choose PO date range/ }));
        await user.click(screen.getByRole('button', { name: 'Last Month' }));
        expect(applied).not.toHaveBeenCalled();
        expect(screen.getAllByRole('spinbutton', { name: /month/i })[0]).toHaveAttribute('aria-valuenow', '9');
        await user.click(screen.getByRole('button', { name: 'Cancel' }));
        await user.click(screen.getByRole('button', { name: /Advanced Filters/ }));
        expect(screen.getAllByRole('spinbutton', { name: /month/i })[0]).toHaveAttribute('aria-valuenow', '10');
        await user.click(screen.getByRole('button', { name: /Choose PO date range/ }));
        await user.click(screen.getByRole('button', { name: 'Last Week' }));
        await user.click(screen.getByRole('button', { name: 'Apply Filters' }));
        expect(applied).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ dateFrom: '2026-10-05', dateTo: '2026-10-11', minAmount: '100' }),
        );
    });

    it('discards unfinished quick edits on Escape and restores the selected dates', async () => {
        const user = userEvent.setup();
        renderFilters('requests', { dateFrom: '2026-10-01', dateTo: '2026-10-15' }, true);
        await user.click(screen.getByRole('button', { name: /Choose PO date range/ }));
        await user.click(screen.getAllByRole('spinbutton', { name: /day/i })[0]);
        await user.keyboard('31');
        expect(screen.getByRole('button', { name: 'Apply Dates' })).toBeDisabled();
        await user.keyboard('{Escape}');
        expect(applied).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: /Choose PO date range/ }));
        expect(screen.getAllByRole('spinbutton', { name: /day/i })[0]).toHaveAttribute('aria-valuenow', '1');
        await user.click(screen.getByRole('button', { name: 'Today' }));
        expect(applied).toHaveBeenCalledExactlyOnceWith({ dateFrom: '2026-10-15', dateTo: '2026-10-15' });
    });

    it('allows typing a new custom range without applying partial dates', async () => {
        const user = userEvent.setup();
        renderFilters('requests', {}, true);
        await user.click(screen.getByRole('button', { name: /Choose PO date range/ }));
        await user.click(screen.getByRole('button', { name: 'Custom Range' }));
        const enter = async (part: string, index: number, text: string) => {
            await user.click(screen.getAllByRole('spinbutton', { name: new RegExp(part, 'i') })[index]);
            await user.keyboard(text);
        };
        await enter('month', 0, '10');
        await enter('day', 0, '1');
        await enter('year', 0, '2026');
        expect(screen.getByRole('button', { name: 'Apply Dates' })).toBeDisabled();
        await enter('month', 1, '10');
        await enter('day', 1, '31');
        await enter('year', 1, '2026');
        expect(applied).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: 'Apply Dates' }));
        expect(applied).toHaveBeenCalledExactlyOnceWith({ dateFrom: '2026-10-01', dateTo: '2026-10-31' });
    });

    it('replaces an incomplete drawer date with a valid preset', async () => {
        const user = userEvent.setup();
        renderFilters('purchase-orders', { dateFrom: '2026-10-01', dateTo: '2026-10-31' });
        await user.click(screen.getByRole('button', { name: /Advanced Filters/ }));
        await user.click(screen.getAllByRole('spinbutton', { name: /day/i })[0]);
        await user.keyboard('{Backspace}{Backspace}');
        await user.click(screen.getByRole('button', { name: /Choose PO date range/ }));
        await user.click(screen.getByRole('button', { name: 'This Month' }));
        await user.click(screen.getByRole('button', { name: 'Apply Filters' }));
        expect(applied).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ dateFrom: '2026-10-01', dateTo: '2026-10-31' }),
        );
    });
});
