import { useEffect, useRef, useState } from 'react';
import { Button } from '@heroui/react';
import { ChevronDown, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import type { IssueStatusFilter } from '../processing-issues-filters';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { getSafeErrorMessage } from '@/ui/components/get-safe-error-message';
import { QueryRefreshNotice } from '@/ui/components/query-refresh-notice';
import { ErrorState } from '@/ui/components/error-state';
import { PageContainer } from '@/ui/layout/page-container';
import { PageHeader } from '@/ui/layout/page-header';
import { ProcessingIssuesTable } from '../components/processing-issues-table';
import { ProcessingJobDialog } from '../components/processing-job-dialog';
import { parseIssueFilters, withIssueFilters } from '../processing-issues-filters';
import { useProcessingIssues, useProcessingJob, useRetryProcessingJob } from '../processing-issues-queries';
import '../processing-issues.css';

/** Only failed and retry-waiting jobs appear here; the backend owns job transitions and retries. */
export default function ProcessingIssuesPage() {
    const { t } = useTranslation(commonNamespace);
    const [searchParams, setSearchParams] = useSearchParams();
    const filters = parseIssueFilters(searchParams);
    const issues = useProcessingIssues(filters);
    const [selectedId, setSelectedId] = useState<number | null>(null);
    const details = useProcessingJob(selectedId);
    const retry = useRetryProcessingJob();
    const [retryError, setRetryError] = useState<string | null>(null);
    const [retryScheduled, setRetryScheduled] = useState<number | null>(null);
    const retryInFlightRef = useRef(false);

    useEffect(() => {
        const data = issues.data;
        if (!data) return;
        const lastPage = Math.max(1, Math.ceil(data.total / data.pageSize));
        if (filters.page > lastPage) {
            setSearchParams((params) => withIssueFilters(params, { page: lastPage }), { replace: true });
        }
    }, [issues.data, filters.page, setSearchParams]);

    function changeStatus(status: IssueStatusFilter) {
        setSearchParams((params) => withIssueFilters(params, { status }), { replace: true });
        setRetryError(null);
        setRetryScheduled(null);
    }

    function openDetails(id: number) {
        setSelectedId(id);
        setRetryError(null);
        setRetryScheduled(null);
    }

    async function retryJob(id: number) {
        if (retryInFlightRef.current) return;
        retryInFlightRef.current = true;
        setRetryError(null);
        setRetryScheduled(null);
        try {
            const result = await retry.mutateAsync(id);
            setRetryScheduled(result.jobId);
        } catch (error) {
            setRetryError(getSafeErrorMessage(error) || t('processing.actions.retryFailed'));
        } finally {
            retryInFlightRef.current = false;
        }
    }

    function changePage(page: number) {
        setSearchParams((params) => withIssueFilters(params, { page }));
    }

    const activeRetryId = retry.isPending ? (retry.variables ?? null) : null;

    return (
        <PageContainer>
            <PageHeader
                title={t('pages.processingIssues.title')}
                description={t('pages.processingIssues.description')}
            />
            <div className="po-processing-content">
                <div className="po-processing-toolbar">
                    <label className="po-processing-filter">
                        <span>{t('processing.filters.status')}</span>
                        <span className="po-processing-filter-select">
                            <select
                                value={filters.status ?? ''}
                                onChange={(event) =>
                                    changeStatus((event.target.value || undefined) as IssueStatusFilter)
                                }
                            >
                                <option value="">{t('processing.filters.all')}</option>
                                <option value="FAILED">{t('statuses.failed')}</option>
                                <option value="RETRY_WAIT">{t('statuses.retryWait')}</option>
                            </select>
                            <ChevronDown size={15} aria-hidden="true" />
                        </span>
                    </label>
                    <Button
                        size="sm"
                        variant="secondary"
                        onPress={() => void issues.refetch()}
                        isDisabled={issues.isFetching}
                        isPending={issues.isFetching}
                    >
                        <RefreshCw size={16} aria-hidden="true" /> {t('processing.actions.refresh')}
                    </Button>
                </div>
                {retryScheduled !== null && (
                    <p className="po-processing-notice" role="status">
                        {t('processing.actions.retryScheduled', { id: retryScheduled })}
                    </p>
                )}
                {retryError && selectedId === null && (
                    <p className="po-processing-retry-error" role="alert">
                        {retryError}
                    </p>
                )}
                {issues.isError && issues.data && <QueryRefreshNotice onRetry={() => void issues.refetch()} />}
                {issues.isError && !issues.data ? (
                    <div className="po-processing-error-card">
                        <ErrorState error={issues.error} onRetry={() => void issues.refetch()} />
                    </div>
                ) : (
                    <ProcessingIssuesTable
                        data={issues.data}
                        loading={issues.isPending}
                        filtered={Boolean(filters.status)}
                        busyJobId={activeRetryId}
                        onDetails={openDetails}
                        onRetry={(id) => void retryJob(id)}
                        onPage={changePage}
                    />
                )}
            </div>
            <ProcessingJobDialog
                jobId={selectedId}
                job={details.data}
                isLoading={details.isPending && selectedId !== null}
                isError={details.isError && selectedId !== null}
                error={details.error}
                retryPending={retry.isPending}
                retryError={selectedId !== null ? retryError : null}
                onRetryFetch={() => void details.refetch()}
                onRetryJob={(id) => void retryJob(id)}
                onClose={() => {
                    setSelectedId(null);
                    setRetryError(null);
                }}
            />
        </PageContainer>
    );
}
