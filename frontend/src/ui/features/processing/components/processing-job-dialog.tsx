import { Button, Modal } from '@heroui/react';
import { AlertTriangle, Clock3, RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';
import type { ProcessingJob } from '@/infra/api/po-automation/contracts/processing';
import { ErrorState } from '@/ui/components/error-state';
import { StatusChip } from '@/ui/components/status-chip';
import { formatIssueDuration, formatIssueTimestamp, issueSource, stageLabelKeys } from '../processing-format';

type JobDialogProps = {
    jobId: number | null;
    job: ProcessingJob | undefined;
    isLoading: boolean;
    error: unknown;
    isError: boolean;
    retryPending: boolean;
    retryError: string | null;
    onRetryFetch: () => void;
    onRetryJob: (jobId: number) => void;
    onClose: () => void;
};

/** Read-only diagnostics: job state and every historical attempt come from the backend. */
export function ProcessingJobDialog({
    jobId,
    job,
    isLoading,
    error,
    isError,
    retryPending,
    retryError,
    onRetryFetch,
    onRetryJob,
    onClose,
}: JobDialogProps) {
    const { t } = useTranslation(commonNamespace);
    const source = job ? issueSource(job) : null;

    return (
        <Modal>
            <Modal.Backdrop
                isOpen={jobId !== null}
                onOpenChange={(open) => {
                    if (!open && !retryPending) onClose();
                }}
                isDismissable={!retryPending}
                isKeyboardDismissDisabled={retryPending}
            >
                <Modal.Container
                    size="lg"
                    placement="center"
                    scroll="inside"
                    className="po-processing-dialog-container"
                >
                    <Modal.Dialog
                        aria-label={t('processing.detail.title', { id: jobId })}
                        className="po-processing-dialog"
                    >
                        <Modal.Header className="po-processing-dialog-header">
                            <div className="po-processing-dialog-heading">
                                <span className="po-processing-dialog-icon" aria-hidden="true">
                                    <AlertTriangle size={19} />
                                </span>
                                <div>
                                    <Modal.Heading>{t('processing.detail.title', { id: jobId })}</Modal.Heading>
                                    <p>{t('processing.detail.description')}</p>
                                </div>
                            </div>
                            <Modal.CloseTrigger />
                        </Modal.Header>
                        <Modal.Body className="po-processing-dialog-body">
                            {isLoading && (
                                <p role="status" className="po-processing-dialog-loading">
                                    {t('processing.detail.loading')}
                                </p>
                            )}
                            {isError && <ErrorState error={error} onRetry={onRetryFetch} />}
                            {job && !isError && (
                                <>
                                    <div className="po-processing-detail-overview">
                                        <div>
                                            <span className="po-processing-detail-label">
                                                {t('processing.table.status')}
                                            </span>
                                            <StatusChip status={job.status} />
                                        </div>
                                        <div>
                                            <span className="po-processing-detail-label">
                                                {t('processing.table.stage')}
                                            </span>
                                            <strong>{t(stageLabelKeys[job.stage])}</strong>
                                        </div>
                                        <div>
                                            <span className="po-processing-detail-label">
                                                {t('processing.table.source')}
                                            </span>
                                            <strong>
                                                {source &&
                                                    (source.kind === 'unknown'
                                                        ? t('processing.table.sourceUnavailable')
                                                        : t(
                                                              source.kind === 'document'
                                                                  ? 'processing.table.document'
                                                                  : 'processing.table.emailMessage',
                                                              { id: source.id },
                                                          ))}
                                            </strong>
                                        </div>
                                        <div>
                                            <span className="po-processing-detail-label">
                                                {t('processing.table.attempts')}
                                            </span>
                                            <strong>
                                                {t('processing.table.attemptCount', {
                                                    count: job.attemptCount,
                                                    max: job.maxAttempts,
                                                })}
                                            </strong>
                                        </div>
                                        {job.status === 'RETRY_WAIT' && (
                                            <div className="po-processing-detail-wide">
                                                <span className="po-processing-detail-label">
                                                    {t('processing.detail.nextRetry')}
                                                </span>
                                                <strong>
                                                    {formatIssueTimestamp(job.nextAttemptAt).date},{' '}
                                                    {formatIssueTimestamp(job.nextAttemptAt).time}
                                                </strong>
                                            </div>
                                        )}
                                    </div>
                                    {job.lastErrorCode && (
                                        <div className="po-processing-detail-latest" role="note">
                                            <AlertTriangle size={16} aria-hidden="true" />
                                            <div>
                                                <strong>{job.lastErrorCode}</strong>
                                                {job.lastErrorMessage && <p>{job.lastErrorMessage}</p>}
                                            </div>
                                        </div>
                                    )}
                                    <section
                                        className="po-processing-attempts"
                                        aria-label={t('processing.detail.history')}
                                    >
                                        <h3>
                                            <Clock3 size={17} aria-hidden="true" />
                                            {t('processing.detail.history')}
                                        </h3>
                                        {job.attempts.length === 0 ? (
                                            <p className="po-processing-no-attempts">
                                                {t('processing.detail.noAttempts')}
                                            </p>
                                        ) : (
                                            <ol className="po-processing-attempt-list">
                                                {job.attempts.map((attempt) => {
                                                    const started = formatIssueTimestamp(attempt.startedAt);
                                                    const finished = attempt.finishedAt
                                                        ? formatIssueTimestamp(attempt.finishedAt)
                                                        : null;
                                                    return (
                                                        <li key={attempt.id} className="po-processing-attempt">
                                                            <div className="po-processing-attempt-heading">
                                                                <strong>
                                                                    {t('processing.detail.attempt', {
                                                                        number: attempt.attemptNumber,
                                                                    })}
                                                                </strong>
                                                                <StatusChip status={attempt.status} />
                                                            </div>
                                                            <dl className="po-processing-attempt-fields">
                                                                <div>
                                                                    <dt>{t('processing.detail.started')}</dt>
                                                                    <dd>
                                                                        {started.date}, {started.time}
                                                                    </dd>
                                                                </div>
                                                                <div>
                                                                    <dt>{t('processing.detail.finished')}</dt>
                                                                    <dd>
                                                                        {finished
                                                                            ? `${finished.date}, ${finished.time}`
                                                                            : '—'}
                                                                    </dd>
                                                                </div>
                                                                <div>
                                                                    <dt>{t('processing.detail.duration')}</dt>
                                                                    <dd>{formatIssueDuration(attempt.durationMs)}</dd>
                                                                </div>
                                                                <div>
                                                                    <dt>{t('processing.detail.retryable')}</dt>
                                                                    <dd>
                                                                        {t(
                                                                            attempt.isRetryable
                                                                                ? 'processing.detail.yes'
                                                                                : 'processing.detail.no',
                                                                        )}
                                                                    </dd>
                                                                </div>
                                                                {attempt.httpStatus !== null && (
                                                                    <div>
                                                                        <dt>{t('processing.detail.httpStatus')}</dt>
                                                                        <dd>{attempt.httpStatus}</dd>
                                                                    </div>
                                                                )}
                                                                {attempt.provider && (
                                                                    <div>
                                                                        <dt>{t('processing.detail.provider')}</dt>
                                                                        <dd>{attempt.provider}</dd>
                                                                    </div>
                                                                )}
                                                                {attempt.model && (
                                                                    <div>
                                                                        <dt>{t('processing.detail.model')}</dt>
                                                                        <dd>{attempt.model}</dd>
                                                                    </div>
                                                                )}
                                                                {attempt.providerRequestId && (
                                                                    <div className="po-processing-attempt-full">
                                                                        <dt>
                                                                            {t('processing.detail.providerRequestId')}
                                                                        </dt>
                                                                        <dd>{attempt.providerRequestId}</dd>
                                                                    </div>
                                                                )}
                                                                {attempt.errorCode && (
                                                                    <div className="po-processing-attempt-full">
                                                                        <dt>{t('processing.detail.errorCode')}</dt>
                                                                        <dd>{attempt.errorCode}</dd>
                                                                    </div>
                                                                )}
                                                                {attempt.errorMessage && (
                                                                    <div className="po-processing-attempt-full">
                                                                        <dt>{t('processing.detail.errorMessage')}</dt>
                                                                        <dd>{attempt.errorMessage}</dd>
                                                                    </div>
                                                                )}
                                                            </dl>
                                                        </li>
                                                    );
                                                })}
                                            </ol>
                                        )}
                                    </section>
                                </>
                            )}
                        </Modal.Body>
                        <Modal.Footer className="po-processing-dialog-footer">
                            {retryError && (
                                <p role="alert" className="po-processing-retry-error">
                                    {retryError}
                                </p>
                            )}
                            <Button variant="secondary" onPress={onClose} isDisabled={retryPending}>
                                {t('processing.actions.close')}
                            </Button>
                            {job?.status === 'FAILED' && (
                                <Button
                                    variant="primary"
                                    onPress={() => onRetryJob(job.jobId)}
                                    isPending={retryPending}
                                    isDisabled={retryPending}
                                >
                                    <RotateCcw size={15} aria-hidden="true" />{' '}
                                    {t(retryPending ? 'processing.actions.retrying' : 'processing.actions.retry')}
                                </Button>
                            )}
                        </Modal.Footer>
                    </Modal.Dialog>
                </Modal.Container>
            </Modal.Backdrop>
        </Modal>
    );
}
