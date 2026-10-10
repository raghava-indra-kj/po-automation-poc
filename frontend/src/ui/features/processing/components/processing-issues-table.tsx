import { Button, Table } from '@heroui/react';
import { ChevronLeft, ChevronRight, RotateCcw, ListTree } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ProcessingIssuePage } from '@/infra/api/po-automation/contracts/processing';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { EmptyState } from '@/ui/components/empty-state';
import { StatusChip } from '@/ui/components/status-chip';
import { formatIssueTimestamp, issueSource, stageLabelKeys } from '../processing-format';
import { getIssuePages } from '../processing-issues-filters';

type IssuesTableProps = {
    data: ProcessingIssuePage | undefined;
    loading: boolean;
    filtered: boolean;
    busyJobId: number | null;
    onDetails: (id: number) => void;
    onRetry: (id: number) => void;
    onPage: (page: number) => void;
};

/** Each row represents one real failing or retrying backend job, not a synthetic Request. */
export function ProcessingIssuesTable({
    data,
    loading,
    filtered,
    busyJobId,
    onDetails,
    onRetry,
    onPage,
}: IssuesTableProps) {
    const { t } = useTranslation(commonNamespace);
    const items = data?.items ?? [];
    const page = data?.page ?? 1;
    const pageSize = data?.pageSize ?? 20;
    const total = data?.total ?? 0;
    const totalPages = Math.ceil(total / pageSize);
    const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
    const last = Math.min(page * pageSize, total);

    return (
        <Table className="po-processing-table">
            <Table.ScrollContainer className="po-processing-table-scroll">
                <Table.Content aria-label={t('processing.table.label')}>
                    <Table.Header>
                        <Table.Column id="source" isRowHeader>
                            {t('processing.table.source')}
                        </Table.Column>
                        <Table.Column id="stage">{t('processing.table.stage')}</Table.Column>
                        <Table.Column id="status">{t('processing.table.status')}</Table.Column>
                        <Table.Column id="attempts">{t('processing.table.attempts')}</Table.Column>
                        <Table.Column id="updated">{t('processing.table.updated')}</Table.Column>
                        <Table.Column id="error">{t('processing.table.error')}</Table.Column>
                        <Table.Column id="action">{t('processing.table.action')}</Table.Column>
                    </Table.Header>
                    <Table.Body
                        items={items}
                        renderEmptyState={() =>
                            loading ? (
                                <div role="status" className="po-processing-loading">
                                    {t('processing.table.loading')}
                                </div>
                            ) : (
                                <EmptyState
                                    title={
                                        filtered
                                            ? t('processing.table.filteredEmptyTitle')
                                            : t('processing.table.emptyTitle')
                                    }
                                    description={
                                        filtered
                                            ? t('processing.table.filteredEmptyDescription')
                                            : t('processing.table.emptyDescription')
                                    }
                                />
                            )
                        }
                    >
                        {(issue) => {
                            const source = issueSource(issue);
                            const updated = formatIssueTimestamp(issue.updatedAt);
                            return (
                                <Table.Row id={issue.jobId} className="po-processing-row">
                                    <Table.Cell>
                                        <div className="po-processing-identity">
                                            <span className="po-processing-identity-icon" aria-hidden="true">
                                                <ListTree size={17} />
                                            </span>
                                            <div className="po-processing-identity-copy">
                                                <strong>
                                                    {source.kind === 'unknown'
                                                        ? t('processing.table.sourceUnavailable')
                                                        : t(
                                                              source.kind === 'document'
                                                                  ? 'processing.table.document'
                                                                  : 'processing.table.gmailMessage',
                                                              { id: source.id },
                                                          )}
                                                </strong>
                                                <span>{t('processing.table.jobId', { id: issue.jobId })}</span>
                                            </div>
                                        </div>
                                    </Table.Cell>
                                    <Table.Cell>
                                        <span className="po-processing-stage">{t(stageLabelKeys[issue.stage])}</span>
                                    </Table.Cell>
                                    <Table.Cell>
                                        <div className="po-processing-state">
                                            <StatusChip status={issue.status} />
                                            {issue.status === 'RETRY_WAIT' && (
                                                <small>
                                                    {t('processing.table.nextAttempt', {
                                                        time: formatIssueTimestamp(issue.nextAttemptAt).time,
                                                    })}
                                                </small>
                                            )}
                                        </div>
                                    </Table.Cell>
                                    <Table.Cell>
                                        <span className="po-processing-attempt-count">
                                            {t('processing.table.attemptCount', {
                                                count: issue.attemptCount,
                                                max: issue.maxAttempts,
                                            })}
                                        </span>
                                    </Table.Cell>
                                    <Table.Cell>
                                        <div className="po-processing-updated">
                                            <span>{updated.date}</span>
                                            <small>{updated.time}</small>
                                        </div>
                                    </Table.Cell>
                                    <Table.Cell>
                                        <div
                                            className="po-processing-error-copy"
                                            title={issue.lastErrorMessage || undefined}
                                        >
                                            <strong>{issue.lastErrorCode || '—'}</strong>
                                            {issue.lastErrorMessage && <span>{issue.lastErrorMessage}</span>}
                                        </div>
                                    </Table.Cell>
                                    <Table.Cell>
                                        <div className="po-processing-row-actions">
                                            <Button
                                                size="sm"
                                                variant="secondary"
                                                onPress={() => onDetails(issue.jobId)}
                                            >
                                                {t('processing.actions.details')}
                                            </Button>
                                            {issue.status === 'FAILED' && (
                                                <Button
                                                    size="sm"
                                                    variant="primary"
                                                    isDisabled={busyJobId !== null}
                                                    isPending={busyJobId === issue.jobId}
                                                    onPress={() => onRetry(issue.jobId)}
                                                >
                                                    <RotateCcw size={14} aria-hidden="true" />{' '}
                                                    {t('processing.actions.retry')}
                                                </Button>
                                            )}
                                        </div>
                                    </Table.Cell>
                                </Table.Row>
                            );
                        }}
                    </Table.Body>
                </Table.Content>
            </Table.ScrollContainer>
            {data && total > 0 && (
                <Table.Footer className="po-processing-table-footer">
                    <span className="po-processing-results-count">
                        {t('processing.pagination.summary', { first, last, total })}
                    </span>
                    {totalPages > 1 && (
                        <nav className="po-processing-pagination" aria-label={t('processing.pagination.label')}>
                            <Button
                                size="sm"
                                variant="secondary"
                                isIconOnly
                                isDisabled={page <= 1}
                                aria-label={t('processing.pagination.previous')}
                                onPress={() => onPage(page - 1)}
                            >
                                <ChevronLeft size={16} aria-hidden="true" />
                            </Button>
                            {getIssuePages(page, totalPages).map((number) => (
                                <Button
                                    key={number}
                                    size="sm"
                                    variant={page === number ? 'primary' : 'tertiary'}
                                    aria-current={page === number ? 'page' : undefined}
                                    aria-label={t('processing.pagination.page', { number })}
                                    onPress={() => onPage(number)}
                                >
                                    {number}
                                </Button>
                            ))}
                            <Button
                                size="sm"
                                variant="secondary"
                                isIconOnly
                                isDisabled={page >= totalPages}
                                aria-label={t('processing.pagination.next')}
                                onPress={() => onPage(page + 1)}
                            >
                                <ChevronRight size={16} aria-hidden="true" />
                            </Button>
                        </nav>
                    )}
                </Table.Footer>
            )}
        </Table>
    );
}
