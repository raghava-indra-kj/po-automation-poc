import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import type { RequestsQuery } from '@/infra/api/po-automation/contracts/requests';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { QueryRefreshNotice } from '@/ui/components/query-refresh-notice';
import { ErrorState } from '@/ui/components/error-state';
import { ListPage } from '@/ui/components/list/list-page';
import { POListFiltersButton } from '@/ui/components/list/po-list-filters';
import { hasPOListFilters } from '@/infra/api/po-automation/contracts/list-filters';
import { ListSearch } from '@/ui/components/list/list-search';
import { RequestStatusFilter } from '../components/request-status-filter';
import { RequestsTable } from '../components/requests-table';
import { UploadPODialog } from '../components/upload-po-dialog';
import { GmailConnectionButton } from '@/ui/features/gmail/gmail-connection-button';
import { REQUESTS_SEARCH_DELAY_MS, parseRequestListFilters, withRequestListFilters } from '../requests-filters';
import { useRequestsList } from '../requests-list-queries';

/** The backend owns search, filtering and pagination; uploading starts the request workflow. */
export default function RequestsPage() {
    const { t } = useTranslation(commonNamespace);
    const [searchParams, setSearchParams] = useSearchParams();
    const filters = parseRequestListFilters(searchParams);
    const [searchInput, setSearchInput] = useState(filters.search);
    const results = useRequestsList(filters);
    const openUploadOnArrival = searchParams.get('upload') === 'new';

    // Consume the navigation intent so returning to this page does not reopen the dialog.
    useEffect(() => {
        if (!openUploadOnArrival) return;
        setSearchParams(
            (params) => {
                const next = new URLSearchParams(params);
                next.delete('upload');
                return next;
            },
            { replace: true },
        );
    }, [openUploadOnArrival, setSearchParams]);

    useEffect(() => {
        setSearchInput(filters.search);
    }, [filters.search]);

    // A bookmark can point past the last page after records are accepted or filters change.
    // Move to the last valid page instead of incorrectly displaying an empty result set.
    useEffect(() => {
        const result = results.data;
        if (result && filters.page > Math.max(1, result.totalPages)) {
            setSearchParams((params) => withRequestListFilters(params, { page: Math.max(1, result.totalPages) }), {
                replace: true,
            });
        }
    }, [results.data, filters.page, setSearchParams]);

    useEffect(() => {
        if (searchInput.trim() === filters.search) return;
        const handle = window.setTimeout(() => {
            setSearchParams((params) => withRequestListFilters(params, { search: searchInput }), { replace: true });
        }, REQUESTS_SEARCH_DELAY_MS);
        return () => window.clearTimeout(handle);
    }, [searchInput, filters.search, setSearchParams]);

    function changePage(page: number) {
        setSearchParams((params) => withRequestListFilters(params, { page }));
    }

    const hasFilters = Boolean(filters.search || filters.status || filters.source) || hasPOListFilters(filters);

    return (
        <ListPage title={t('pages.requests.title')} description={t('pages.requests.description')}>
            <section className="po-list-panel">
                {results.isError && results.data && <QueryRefreshNotice onRetry={() => void results.refetch()} />}
                <RequestsTable
                    error={
                        results.isError && !results.data ? (
                            <ErrorState error={results.error} onRetry={() => void results.refetch()} />
                        ) : undefined
                    }
                    toolbar={{
                        search: (
                            <div className="po-list-toolbar-search-actions">
                                <div className="po-list-toolbar-search-filters">
                                    <ListSearch
                                        label={t('requests.filters.search')}
                                        placeholder={t('requests.filters.searchPlaceholder')}
                                        value={searchInput}
                                        onChange={setSearchInput}
                                    />
                                    <div className="po-list-inline-status">
                                        <RequestStatusFilter
                                            status={filters.status}
                                            onChange={(status) =>
                                                setSearchParams(
                                                    (params) => withRequestListFilters(params, { status }),
                                                    { replace: true },
                                                )
                                            }
                                        />
                                    </div>
                                    <POListFiltersButton
                                        scope="requests"
                                        filters={filters}
                                        onApply={(changes) =>
                                            setSearchParams((params) => withRequestListFilters(params, changes))
                                        }
                                    />
                                </div>
                                <div className="po-list-toolbar-actions">
                                    <GmailConnectionButton />
                                    <UploadPODialog initiallyOpen={openUploadOnArrival} />
                                </div>
                            </div>
                        ),
                    }}
                    data={results.data}
                    isLoading={results.isPending}
                    hasFilters={hasFilters}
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
                                withRequestListFilters(params, {
                                    sortBy: sort?.column as RequestsQuery['sortBy'],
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
