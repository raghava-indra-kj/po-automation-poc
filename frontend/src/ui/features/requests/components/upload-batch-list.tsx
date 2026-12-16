import { useEffect, useRef } from 'react';
import { Button, Spinner } from '@heroui/react';
import { AlertTriangle, ArrowRight, CheckCircle2, Clock3, XCircle } from 'lucide-react';
import { DocumentFileIcon } from '@/ui/components/document-file-icon';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { formatDecimalFileSize } from '@/core/formatting/file-size';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { poQueryKeys } from '@/ui/query/po-query-keys';
import { getDocumentUploadOutcome } from '../upload/document-upload-state';
import { useDocumentUploadStatus } from '../upload/use-document-upload';
import type { BatchEntry } from '../upload/use-batch-upload';

/** One line per file: where it is, and a way into its Request once it is ready. */
export function UploadBatchList({
    entries,
    isOpen,
    onReview,
}: {
    entries: BatchEntry[];
    isOpen: boolean;
    onReview: (requestReference: string) => void;
}) {
    const { t } = useTranslation(commonNamespace);
    const uploaded = entries.filter((entry) => entry.state === 'uploaded' || entry.state === 'failed').length;
    const failed = entries.filter((entry) => entry.state === 'failed').length;
    const done = uploaded === entries.length;
    return (
        <div className="po-upload-batch-panel">
            <div className="po-upload-batch-summary">
                <strong>
                    {done
                        ? t('requests.upload.batchDone', { count: entries.length - failed })
                        : t('requests.upload.batchProgressCount', { done: uploaded, total: entries.length })}
                </strong>
                {done && <span>{t('requests.upload.backgroundHint')}</span>}
                <div
                    className="po-upload-batch-bar"
                    role="progressbar"
                    aria-label={t('requests.upload.batchProgress')}
                    aria-valuemin={0}
                    aria-valuemax={entries.length}
                    aria-valuenow={uploaded}
                >
                    <span style={{ width: `${(uploaded / entries.length) * 100}%` }} />
                </div>
            </div>
            <ul className="po-upload-batch" aria-label={t('requests.upload.batchProgress')} aria-live="polite">
                {entries.map((entry) => (
                    <UploadBatchRow key={entry.id} entry={entry} isOpen={isOpen} onReview={onReview} />
                ))}
            </ul>
        </div>
    );
}

function UploadBatchRow({
    entry,
    isOpen,
    onReview,
}: {
    entry: BatchEntry;
    isOpen: boolean;
    onReview: (requestReference: string) => void;
}) {
    const { t } = useTranslation(commonNamespace);
    const queryClient = useQueryClient();
    const tracking = useDocumentUploadStatus(entry.documentId, isOpen);
    const status = tracking.data;
    const outcome = status ? getDocumentUploadOutcome(status) : null;
    const refreshedFor = useRef('');

    // The list of Requests is refreshed once for each result this file reaches.
    useEffect(() => {
        if (!status || !outcome) return;
        const marker = `${status.requestId ?? 'none'}:${outcome.kind}`;
        if (refreshedFor.current === marker) return;
        refreshedFor.current = marker;
        if (status.requestId !== null && status.requestId > 0) {
            void queryClient.invalidateQueries({ queryKey: poQueryKeys.requests.all });
        }
        if (outcome.kind === 'failed') void queryClient.invalidateQueries({ queryKey: poQueryKeys.processing.all });
    }, [status, outcome, queryClient]);

    let icon = <Spinner size="sm" />;
    let text = t('requests.upload.uploading');
    let tone = 'working';
    if (entry.state === 'queued') {
        icon = <Clock3 size={16} />;
        text = t('requests.upload.queued');
        tone = 'waiting';
    } else if (entry.state === 'failed') {
        icon = <AlertTriangle size={16} />;
        text = entry.error || t('requests.upload.errors.uploadFailed');
        tone = 'error';
    } else if (entry.state === 'uploaded') {
        if (tracking.isError) {
            icon = <AlertTriangle size={16} />;
            text = t('requests.upload.statusUnavailableTitle');
            tone = 'error';
        } else if (!outcome) {
            text = t('requests.upload.checkingShort');
        } else if (outcome.kind === 'identifying') {
            text = t(outcome.retryWaiting ? 'requests.upload.waitingRetry' : 'requests.upload.checkingShort');
        } else if (outcome.kind === 'extracting') {
            text = t(outcome.retryWaiting ? 'requests.upload.waitingRetry' : 'requests.upload.extractingShort');
        } else if (outcome.kind === 'ready') {
            icon = <CheckCircle2 size={16} />;
            text = t('requests.upload.readyTitle');
            tone = 'success';
        } else if (outcome.kind === 'notPO') {
            icon = <XCircle size={16} />;
            text = t('requests.upload.notPoTitle');
            tone = 'neutral';
        } else if (outcome.kind === 'failed') {
            icon = <AlertTriangle size={16} />;
            text = outcome.errorMessage || t('requests.upload.failedTitle');
            tone = 'error';
        } else {
            icon = <AlertTriangle size={16} />;
            text = t('requests.upload.invalidTitle');
            tone = 'error';
        }
    }

    return (
        <li className="po-upload-batch-row" data-tone={tone}>
            <DocumentFileIcon filename={entry.file.name} size={16} className="po-upload-batch-file-icon" />
            <div className="po-upload-batch-file">
                <span className="po-upload-selected-name" title={entry.file.name}>
                    {entry.file.name}
                </span>
                <small>{formatDecimalFileSize(entry.file.size)}</small>
            </div>
            <span className="po-upload-batch-status" role="status">
                <span className="po-upload-batch-icon" aria-hidden="true">
                    {icon}
                </span>
                {text}
            </span>
            {outcome?.kind === 'ready' && (
                <Button size="sm" variant="secondary" onPress={() => onReview(outcome.requestReference)}>
                    {t('requests.upload.reviewShort')}
                    <ArrowRight size={14} aria-hidden="true" />
                </Button>
            )}
        </li>
    );
}
