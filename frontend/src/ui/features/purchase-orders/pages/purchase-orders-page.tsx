import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { QueryRefreshNotice } from '@/ui/components/query-refresh-notice';
import { ErrorState } from '@/ui/components/error-state';
import { ListPage } from '@/ui/components/list/list-page';
import { OrdersTable } from '../components/orders-table';
import { OrdersToolbar } from '../components/orders-toolbar';
import { OrderExportButton } from '../components/order-export-button';
import { ORDERS_SEARCH_DELAY_MS, parseOrderListFilters, withOrderListFilters } from '../orders-filters';
import { useOrdersList } from '../orders-list-queries';
import { NewPurchaseOrderButton } from '@/ui/features/requests/components/new-purchase-order-button';
import type { OrdersQuery } from '@/infra/api/po-automation/contracts/orders';

/** Accepted orders are queried from the backend; this page does not recreate PO acceptance logic. */
export default function PurchaseOrdersPage() {
    const { t } = useTranslation(commonNamespace);
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const filters = parseOrderListFilters(searchParams);
    const [searchInput, setSearchInput] = useState(filters.search);
    const results = useOrdersList(filters);
    const allOrders = useOrdersList({ page: 1, pageSize: 1, search: '' }, Boolean(filters.search));
    const exportTotal = filters.search ? allOrders.data?.total : results.data?.total;

    useEffect(() => {
        setSearchInput(filters.search);
    }, [filters.search]);

    // Records may change while a bookmarked page is open; clamp to the last valid page.
    useEffect(() => {
        const result = results.data;
        if (result && filters.page > Math.max(1, result.totalPages)) {
            setSearchParams((params) => withOrderListFilters(params, { page: Math.max(1, result.totalPages) }), {
                replace: true,
            });
        }
    }, [results.data, filters.page, setSearchParams]);

    useEffect(() => {
        if (searchInput.trim() === filters.search) return;
        const handle = window.setTimeout(() => {
            setSearchParams((params) => withOrderListFilters(params, { search: searchInput }), { replace: true });
        }, ORDERS_SEARCH_DELAY_MS);
        return () => window.clearTimeout(handle);
    }, [searchInput, filters.search, setSearchParams]);

    function changePage(page: number) {
        setSearchParams((params) => withOrderListFilters(params, { page }));
    }

    return (
        <ListPage title={t('pages.purchaseOrders.title')} description={t('pages.purchaseOrders.description')}>
            <section className="po-list-panel">
                {results.isError && results.data && <QueryRefreshNotice onRetry={() => void results.refetch()} />}
                <OrdersTable
                    error={
                        results.isError && !results.data ? (
                            <ErrorState error={results.error} onRetry={() => void results.refetch()} />
                        ) : undefined
                    }
                    toolbar={{
                        search: (
                            <div className="po-list-toolbar-search-actions">
                                <OrdersToolbar search={searchInput} onSearchChange={setSearchInput} />
                                <div className="po-list-toolbar-actions">
                                    <OrderExportButton all isDisabled={!exportTotal} />
                                    <NewPurchaseOrderButton onPress={() => navigate('/requests?upload=new')} />
                                </div>
                            </div>
                        ),
                    }}
                    data={results.data}
                    isLoading={results.isPending}
                    hasSearch={Boolean(filters.search)}
                    onPageChange={changePage}
                    sort={
                        filters.sortBy
                            ? {
                                  column: filters.sortBy,
                                  direction: filters.sortDirection === 'desc' ? 'descending' : 'ascending',
                              }
                            : undefined
                    }
                    onSortChange={(sort) =>
                        setSearchParams(
                            (params) =>
                                withOrderListFilters(params, {
                                    sortBy: sort?.column as OrdersQuery['sortBy'],
                                    sortDirection: sort
                                        ? sort.direction === 'descending'
                                            ? 'desc'
                                            : 'asc'
                                        : undefined,
                                }),
                            { replace: true },
                        )
                    }
                />
            </section>
        </ListPage>
    );
}
