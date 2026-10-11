import type { ReactNode } from 'react';
import { Button, Table } from '@heroui/react';
import { RotateCcw, Eye } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ProcessingIssuePage } from '@/infra/api/po-automation/contracts/processing';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { EmptyState } from '@/ui/components/empty-state';
import { StatusChip } from '@/ui/components/status-chip';
import { formatIssueTimestamp, issueSource, stageLabelKeys } from '../processing-format';
import { ListPagination } from '@/ui/components/list/list-pagination';
import { ListText } from '@/ui/components/list/list-text';

type IssuesTableProps = {
    toolbar: ReactNode;
    error?: ReactNode;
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
    toolbar,
    error,
    loading,
    filtered,
    busyJobId,
    onDetails,
    onRetry,
    onPage,
}: IssuesTableProps) {
    const { t } = useTranslation(commonNamespace);
    const items = data?.items ?? [];
    return (
        <section className="po-list-collection">
            <header className="po-list-card-header">
                <div className="po-list-card-header-content">
                    <div className="po-list-toolbar">{toolbar}</div>
                </div>
            </header>
            {error ? (
                <div className="po-list-error">{error}</div>
            ) : (
                <Table className="po-list-table po-list-table--issues">
                    <Table.ScrollContainer className="po-list-card-body">
                        <Table.Content className="po-list-table-content" aria-label={t('processing.table.label')}>
                            <Table.Header>
                                <Table.Column id="source" className="po-processing-source-column" isRowHeader>
                                    {t('processing.table.source')}
                                </Table.Column>
                                <Table.Column id="stage" className="po-processing-stage-column">
                                    {t('processing.table.stage')}
                                </Table.Column>
                                <Table.Column id="status" className="po-list-status-column">
                                    {t('processing.table.status')}
                                </Table.Column>
                                <Table.Column id="attempts" className="po-processing-attempts-column">
                                    {t('processing.table.attempts')}
                                </Table.Column>
                                <Table.Column id="updated" className="po-list-date-column">
                                    {t('processing.table.updated')}
                                </Table.Column>
                                <Table.Column id="error" className="po-processing-error-column">
                                    {t('processing.table.error')}
                                </Table.Column>
                                <Table.Column id="action" className="po-list-action-column">
                                    {t('processing.table.action')}
                                </Table.Column>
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
                                        <Table.Row id={issue.jobId} className="po-list-document-row">
                                            <Table.Cell>
                                                <div className="po-processing-identity">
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
                                                <span className="po-processing-stage">
                                                    {t(stageLabelKeys[issue.stage])}
                                                </span>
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
                                                    <strong>
                                                        <ListText text={issue.lastErrorCode} />
                                                    </strong>
                                                    {issue.lastErrorMessage && (
                                                        <ListText text={issue.lastErrorMessage} />
                                                    )}
                                                </div>
                                            </Table.Cell>
                                            <Table.Cell className="po-list-action-column">
                                                <div className="po-processing-row-actions">
                                                    <Button
                                                        size="sm"
                                                        variant="secondary"
                                                        className="po-list-row-action"
                                                        onPress={() => onDetails(issue.jobId)}
                                                    >
                                                        <Eye size={16} aria-hidden="true" />{' '}
                                                        {t('processing.actions.details')}
                                                    </Button>
                                                    {issue.status === 'FAILED' && (
                                                        <Button
                                                            size="sm"
                                                            variant="secondary"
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
                    {data && (
                        <Table.Footer className="po-list-card-footer">
                            <div className="po-list-card-footer-content">
                                <ListPagination
                                    data={{ ...data, totalPages: Math.ceil(data.total / data.pageSize) }}
                                    kind="processing"
                                    onPageChange={onPage}
                                />
                            </div>
                        </Table.Footer>
                    )}
                </Table>
            )}
        </section>
    );
}
