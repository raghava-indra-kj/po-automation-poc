import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import type { RequestStatus, DocumentSource } from '@/infra/api/po-automation/contracts/common';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { QueryRefreshNotice } from '@/ui/components/query-refresh-notice';
import { ErrorState } from '@/ui/components/error-state';
import { ListPage } from '@/ui/components/list/list-page';
import { ListSearch } from '@/ui/components/list/list-search';
import { RequestStatusSummary } from '../components/request-status-summary';
import { RequestsTable } from '../components/requests-table';
import { RequestsToolbar } from '../components/requests-toolbar';
import { UploadPODialog } from '../components/upload-po-dialog';
import { GmailSyncButton } from '@/ui/features/gmail/gmail-sync-button';
import { REQUESTS_SEARCH_DELAY_MS, parseRequestListFilters, withRequestListFilters } from '../requests-filters';
import { useRequestsCounts, useRequestsList } from '../requests-list-queries';

/** Requests is the working landing page. The backend owns search, filtering and pagination. */
export default function RequestsPage() {
    const { t } = useTranslation(commonNamespace);
    const [searchParams, setSearchParams] = useSearchParams();
    const filters = parseRequestListFilters(searchParams);
    const [searchInput, setSearchInput] = useState(filters.search);
    const results = useRequestsList(filters);
    const counts = useRequestsCounts(filters);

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

    function changeStatus(status: RequestStatus | undefined) {
        setSearchParams((params) => withRequestListFilters(params, { status }), { replace: true });
    }
    function changeSource(source: DocumentSource | undefined) {
        setSearchParams((params) => withRequestListFilters(params, { source }), { replace: true });
    }
    function changePage(page: number) {
        setSearchParams((params) => withRequestListFilters(params, { page }));
    }

    const hasFilters = Boolean(filters.search || filters.status || filters.source);

    return (
        <ListPage
            title={t('pages.requests.title')}
            description={t('pages.requests.description')}
            actions={
                <>
                    <GmailSyncButton />
                    <UploadPODialog />
                </>
            }
        >
            <section className="po-list-panel">
                {results.isError && results.data && <QueryRefreshNotice onRetry={() => void results.refetch()} />}
                <RequestsTable
                    error={
                        results.isError && !results.data ? (
                            <ErrorState error={results.error} onRetry={() => void results.refetch()} />
                        ) : undefined
                    }
                    toolbar={{
                        heading: (
                            <RequestStatusSummary
                                counts={counts}
                                selectedStatus={filters.status}
                                onSelectStatus={changeStatus}
                            />
                        ),
                        actions: (
                            <RequestsToolbar
                                status={filters.status}
                                onStatusChange={changeStatus}
                                source={filters.source}
                                onSourceChange={changeSource}
                                onReset={() =>
                                    setSearchParams(
                                        (params) =>
                                            withRequestListFilters(params, { status: undefined, source: undefined }),
                                        { replace: true },
                                    )
                                }
                            />
                        ),
                        search: (
                            <ListSearch
                                label={t('requests.filters.search')}
                                placeholder={t('requests.filters.searchPlaceholder')}
                                value={searchInput}
                                onChange={setSearchInput}
                            />
                        ),
                    }}
                    data={results.data}
                    isLoading={results.isPending}
                    hasFilters={hasFilters}
                    onPageChange={changePage}
                    onPageSizeChange={(pageSize) =>
                        setSearchParams((params) => withRequestListFilters(params, { pageSize }))
                    }
                />
            </section>
        </ListPage>
    );
}
