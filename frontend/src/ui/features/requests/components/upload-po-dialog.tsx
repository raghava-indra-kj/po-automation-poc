import { useEffect, useId, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { Button, Modal, Spinner, Tooltip } from '@heroui/react';
import { AlertTriangle, ArrowRight, CheckCircle2, Clock3, Plus, X, XCircle } from 'lucide-react';
import { DocumentFileIcon } from '@/ui/components/document-file-icon';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { formatDecimalFileSize } from '@/core/formatting/file-size';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { getSafeErrorMessage } from '@/ui/components/get-safe-error-message';
import { poQueryKeys } from '@/ui/query/po-query-keys';
import { getDocumentUploadOutcome, type DocumentUploadOutcome } from '../upload/document-upload-state';
import {
    MAX_PO_UPLOAD_BYTES,
    PO_UPLOAD_ACCEPT,
    validatePOUpload,
    type UploadValidationIssue,
} from '../upload/upload-file-validation';
import { MAX_BATCH_FILES, useBatchUpload } from '../upload/use-batch-upload';
import { useDocumentUploadStatus, useUploadDocument } from '../upload/use-document-upload';
import { NewPurchaseOrderButton } from './new-purchase-order-button';
import { UploadBatchList } from './upload-batch-list';
import '../upload/upload.css';

const issueKey = {
    missing: 'requests.upload.errors.missing',
    multiple: 'requests.upload.errors.multiple',
    empty: 'requests.upload.errors.empty',
    tooLarge: 'requests.upload.errors.tooLarge',
    unsupported: 'requests.upload.errors.unsupported',
    mismatch: 'requests.upload.errors.mismatch',
} as const satisfies Record<UploadValidationIssue, string>;

/** File selection is native; dialog and action buttons use HeroUI v3 primitives. */
export function UploadPODialog({ initiallyOpen = false }: { initiallyOpen?: boolean }) {
    const { t } = useTranslation(commonNamespace);
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const inputId = useId();
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [isOpen, setIsOpen] = useState(initiallyOpen);
    const [files, setFiles] = useState<File[]>([]);
    const [problems, setProblems] = useState<SelectionProblem[]>([]);
    const [dragOver, setDragOver] = useState(false);
    const [documentId, setDocumentId] = useState<number | null>(null);
    const invalidatedRef = useRef('');
    const uploadInFlightRef = useRef(false);
    const upload = useUploadDocument();
    const batch = useBatchUpload();
    const isBatch = batch.entries.length > 0;
    const file = files.length === 1 ? files[0] : null;
    const tracking = useDocumentUploadStatus(documentId, isOpen);
    const status = tracking.data;
    const outcome = status ? getDocumentUploadOutcome(status) : null;

    // The server may create the Request before extraction finishes: refresh the list at both transitions.
    useEffect(() => {
        if (!status) return;
        const marker = `${status.documentId}:${status.requestId ?? 'none'}:${outcome?.kind}`;
        if (invalidatedRef.current === marker) return;
        invalidatedRef.current = marker;
        if (status.requestId !== null && status.requestId > 0) {
            void queryClient.invalidateQueries({ queryKey: poQueryKeys.requests.all });
        }
        if (outcome?.kind === 'failed') {
            void queryClient.invalidateQueries({ queryKey: poQueryKeys.processing.all });
        }
    }, [status, outcome?.kind, queryClient]);

    function selectFiles(selected: FileList | File[] | null) {
        if (!selected || selected.length === 0) return;
        const rejected: SelectionProblem[] = [];
        const accepted: File[] = [];
        const known = new Set(files.map(fileKey));
        for (const candidate of Array.from(selected)) {
            const issue = validatePOUpload(candidate);
            if (issue) rejected.push({ name: candidate.name, issue });
            else if (!known.has(fileKey(candidate))) {
                known.add(fileKey(candidate));
                accepted.push(candidate);
            }
        }
        const room = MAX_BATCH_FILES - files.length;
        if (accepted.length > room) rejected.push({ name: null, issue: 'tooMany' });
        setFiles([...files, ...accepted.slice(0, Math.max(room, 0))]);
        setProblems(rejected);
        upload.reset();
    }

    function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
        selectFiles(event.target.files);
        // Allow the user to reselect an identical filename after validation errors.
        event.target.value = '';
    }

    function handleDrop(event: DragEvent<HTMLElement>) {
        event.preventDefault();
        setDragOver(false);
        if (documentId !== null || isBatch || upload.isPending) return;
        selectFiles(event.dataTransfer.files);
    }

    function removeFile(target: File) {
        setFiles((current) => current.filter((candidate) => candidate !== target));
        setProblems([]);
        upload.reset();
    }

    function resetForAnotherUpload() {
        setFiles([]);
        setProblems([]);
        setDocumentId(null);
        setDragOver(false);
        upload.reset();
        batch.reset();
        invalidatedRef.current = '';
        if (fileInputRef.current) fileInputRef.current.value = '';
    }

    function submit() {
        if (files.length > 1) {
            if (!batch.running) void batch.start(files);
            return;
        }
        const error = validatePOUpload(file);
        if (error) {
            setProblems([{ name: file?.name ?? null, issue: error }]);
            return;
        }
        if (!file || uploadInFlightRef.current || upload.isPending || documentId !== null) return;
        uploadInFlightRef.current = true;
        upload.mutate(file, {
            onSuccess: (result) => {
                setDocumentId(result.documentId);
            },
            onSettled: () => {
                uploadInFlightRef.current = false;
            },
        });
    }

    const busy = upload.isPending || batch.running;

    function handleOpenChange(nextOpen: boolean) {
        if (!nextOpen && (busy || uploadInFlightRef.current)) return;
        setIsOpen(nextOpen);
    }

    function openRequest(requestReference: string) {
        setIsOpen(false);
        navigate(`/requests/${requestReference}`);
    }

    const isTracking = documentId !== null;
    const isTerminal =
        outcome?.kind === 'ready' ||
        outcome?.kind === 'notPO' ||
        outcome?.kind === 'failed' ||
        outcome?.kind === 'invalidResult';

    return (
        <Modal>
            <NewPurchaseOrderButton onPress={() => setIsOpen(true)} />
            <Modal.Backdrop
                isOpen={isOpen}
                onOpenChange={handleOpenChange}
                isDismissable={!busy}
                isKeyboardDismissDisabled={busy}
            >
                <Modal.Container size="md" placement="center" scroll="inside" className="po-upload-modal-container">
                    <Modal.Dialog
                        aria-label={t('requests.upload.title')}
                        className={`po-upload-modal-dialog${files.length > 1 || isBatch ? ' is-batch' : ''}`}
                    >
                        <Modal.Header className="po-upload-modal-header">
                            <Modal.Heading className="po-upload-modal-heading">
                                {t('requests.upload.title')}
                            </Modal.Heading>
                            {!busy && <Modal.CloseTrigger />}
                        </Modal.Header>
                        <Modal.Body className="po-upload-modal-body">
                            {isBatch ? (
                                <UploadBatchList entries={batch.entries} isOpen={isOpen} onReview={openRequest} />
                            ) : !isTracking ? (
                                <div className="po-upload-selection">
                                    <input
                                        ref={fileInputRef}
                                        id={inputId}
                                        type="file"
                                        multiple
                                        className="po-upload-file-input"
                                        accept={PO_UPLOAD_ACCEPT}
                                        aria-label={t('requests.upload.chooseFile')}
                                        onChange={handleFileChange}
                                        disabled={upload.isPending}
                                    />
                                    {files.length > 0 ? (
                                        <>
                                            <ul
                                                className="po-upload-file-list"
                                                aria-label={t('requests.upload.selectedFile')}
                                            >
                                                {files.map((selected) => (
                                                    <li key={fileKey(selected)} className="po-upload-selected-file">
                                                        <span className="po-upload-pdf-icon" aria-hidden="true">
                                                            <DocumentFileIcon filename={selected.name} size={24} />
                                                        </span>
                                                        <div className="po-upload-file-details">
                                                            <span
                                                                className="po-upload-selected-name"
                                                                title={selected.name}
                                                            >
                                                                {selected.name}
                                                            </span>
                                                            <small>{formatDecimalFileSize(selected.size)}</small>
                                                        </div>
                                                        <Tooltip delay={250}>
                                                            <Button
                                                                size="sm"
                                                                variant="tertiary"
                                                                isIconOnly
                                                                aria-label={t('requests.upload.removeFile', {
                                                                    name: selected.name,
                                                                })}
                                                                isDisabled={upload.isPending}
                                                                onPress={() => removeFile(selected)}
                                                            >
                                                                <X size={16} aria-hidden="true" />
                                                            </Button>
                                                            <Tooltip.Content>
                                                                {t('requests.upload.removeFileShort')}
                                                            </Tooltip.Content>
                                                        </Tooltip>
                                                    </li>
                                                ))}
                                            </ul>
                                            {files.length < MAX_BATCH_FILES && (
                                                <Button
                                                    size="sm"
                                                    variant="tertiary"
                                                    className="po-upload-add-more"
                                                    onPress={() => fileInputRef.current?.click()}
                                                    isDisabled={upload.isPending}
                                                >
                                                    <Plus size={15} aria-hidden="true" />
                                                    {t('requests.upload.addMore')}
                                                </Button>
                                            )}
                                        </>
                                    ) : (
                                        <div
                                            className={`po-upload-dropzone${dragOver ? ' is-dragging' : ''}`}
                                            onDragEnter={(event) => {
                                                event.preventDefault();
                                                setDragOver(true);
                                            }}
                                            onDragOver={(event) => event.preventDefault()}
                                            onDragLeave={(event) => {
                                                event.preventDefault();
                                                setDragOver(false);
                                            }}
                                            onDrop={handleDrop}
                                        >
                                            <label htmlFor={inputId} className="po-upload-file-label">
                                                <span className="po-upload-pdf-icon" aria-hidden="true">
                                                    <DocumentFileIcon size={28} />
                                                </span>
                                                <strong>{t('requests.upload.dropHint')}</strong>
                                                <span>
                                                    {t('requests.upload.or')}{' '}
                                                    <span className="po-upload-browse">
                                                        {t('requests.upload.chooseFile')}
                                                    </span>
                                                </span>
                                                <small className="po-upload-file-hint">
                                                    {t('requests.upload.allowedTypes', {
                                                        maxSize: formatDecimalFileSize(MAX_PO_UPLOAD_BYTES, {
                                                            maximumFractionDigits: 2,
                                                        }),
                                                        maxFiles: MAX_BATCH_FILES,
                                                    })}
                                                </small>
                                            </label>
                                        </div>
                                    )}
                                    {problems.length > 0 && (
                                        <div className="po-upload-inline-error" role="alert">
                                            {problems.map((problem) => (
                                                <p key={`${problem.name}-${problem.issue}`}>
                                                    {problem.name ? `${problem.name}: ` : ''}
                                                    {problem.issue === 'tooMany'
                                                        ? t('requests.upload.errors.tooMany', { max: MAX_BATCH_FILES })
                                                        : t(issueKey[problem.issue])}
                                                </p>
                                            ))}
                                        </div>
                                    )}
                                    {upload.isError && (
                                        <p className="po-upload-inline-error" role="alert">
                                            {getSafeErrorMessage(upload.error) ||
                                                t('requests.upload.errors.uploadFailed')}
                                        </p>
                                    )}
                                </div>
                            ) : (
                                <UploadTracking
                                    statusFilename={status?.originalFilename || file?.name || null}
                                    outcome={outcome}
                                    isLoading={tracking.isPending}
                                    isError={tracking.isError}
                                    safeError={tracking.isError ? getSafeErrorMessage(tracking.error) : null}
                                    onRetry={() => void tracking.refetch()}
                                />
                            )}
                        </Modal.Body>
                        <Modal.Footer className="po-upload-modal-footer">
                            {outcome?.kind !== 'ready' && (
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    onPress={() => handleOpenChange(false)}
                                    isDisabled={busy}
                                >
                                    {isTracking || isBatch ? t('requests.upload.close') : t('requests.upload.cancel')}
                                </Button>
                            )}
                            {isBatch ? (
                                !batch.running && (
                                    <Button size="sm" variant="primary" onPress={resetForAnotherUpload}>
                                        {t('requests.upload.another')}
                                    </Button>
                                )
                            ) : !isTracking ? (
                                <Button
                                    variant="primary"
                                    size="sm"
                                    onPress={submit}
                                    isDisabled={files.length === 0 || upload.isPending}
                                    isPending={upload.isPending}
                                >
                                    {upload.isPending
                                        ? t('requests.upload.uploading')
                                        : files.length > 1
                                          ? t('requests.upload.submitMany', { count: files.length })
                                          : t('requests.upload.submit')}
                                </Button>
                            ) : (
                                <>
                                    {(isTerminal || tracking.isError) && (
                                        <Button size="sm" variant="secondary" onPress={resetForAnotherUpload}>
                                            {t('requests.upload.another')}
                                        </Button>
                                    )}
                                    {outcome?.kind === 'ready' && (
                                        <Button
                                            size="sm"
                                            variant="primary"
                                            onPress={() => openRequest(outcome.requestReference)}
                                        >
                                            {t('requests.upload.reviewRequest')}
                                            <ArrowRight size={15} aria-hidden="true" />
                                        </Button>
                                    )}
                                </>
                            )}
                        </Modal.Footer>
                    </Modal.Dialog>
                </Modal.Container>
            </Modal.Backdrop>
        </Modal>
    );
}

type SelectionProblem = { name: string | null; issue: UploadValidationIssue | 'tooMany' };

/** The same file picked twice is one file. */
function fileKey(file: File) {
    return `${file.name}:${file.size}:${file.lastModified}`;
}

type UploadTrackingProps = {
    statusFilename: string | null;
    outcome: DocumentUploadOutcome | null;
    isLoading: boolean;
    isError: boolean;
    safeError: string | null;
    onRetry: () => void;
};

function UploadTracking({ statusFilename, outcome, isLoading, isError, safeError, onRetry }: UploadTrackingProps) {
    const { t } = useTranslation(commonNamespace);
    const isProcessing = outcome?.kind === 'identifying' || outcome?.kind === 'extracting';

    return (
        <div className="po-upload-tracking" aria-live="polite" aria-atomic="true">
            {statusFilename && (
                <div className="po-upload-tracking-file">
                    <span className="po-upload-pdf-icon" aria-hidden="true">
                        <DocumentFileIcon filename={statusFilename} size={22} />
                    </span>
                    <span className="po-upload-selected-name" title={statusFilename}>
                        {statusFilename}
                    </span>
                </div>
            )}
            {!isError && outcome && (isProcessing || outcome.kind === 'failed') && (
                <ExtractionSteps outcome={outcome} />
            )}
            {isError ? (
                <div className="po-upload-outcome po-upload-outcome--error" role="alert">
                    <AlertTriangle size={23} aria-hidden="true" />
                    <div>
                        <h3>{t('requests.upload.statusUnavailableTitle')}</h3>
                        <p>{safeError || t('requests.upload.statusUnavailableDescription')}</p>
                        <Button size="sm" variant="secondary" onPress={onRetry}>
                            {t('feedback.retry')}
                        </Button>
                    </div>
                </div>
            ) : isLoading || !outcome ? (
                <div className="po-upload-outcome" role="status">
                    <Spinner size="sm" aria-label={t('requests.upload.processing')} />
                    <div>
                        <h3>{t('requests.upload.processing')}</h3>
                    </div>
                </div>
            ) : isProcessing ? (
                <p className="po-upload-background-hint">{t('requests.upload.backgroundHint')}</p>
            ) : outcome.kind === 'notPO' ? (
                <div className="po-upload-outcome po-upload-outcome--neutral" role="status">
                    <XCircle size={26} aria-hidden="true" />
                    <div>
                        <h3>{t('requests.upload.notPoTitle')}</h3>
                        <p>{t('requests.upload.notPoDescription')}</p>
                    </div>
                </div>
            ) : outcome.kind === 'ready' ? (
                <div className="po-upload-outcome po-upload-outcome--success" role="status">
                    <CheckCircle2 size={26} aria-hidden="true" />
                    <div>
                        <h3>{t('requests.upload.readyTitle')}</h3>
                    </div>
                </div>
            ) : (
                <div className="po-upload-outcome po-upload-outcome--error" role="alert">
                    <AlertTriangle size={26} aria-hidden="true" />
                    <div>
                        <h3>
                            {t(
                                outcome.kind === 'failed'
                                    ? 'requests.upload.failedTitle'
                                    : 'requests.upload.invalidTitle',
                            )}
                        </h3>
                        <p>
                            {outcome.kind === 'failed'
                                ? outcome.errorMessage || t('requests.upload.failedDescription')
                                : t('requests.upload.invalidDescription')}
                        </p>
                        {outcome.kind === 'failed' && outcome.errorCode && (
                            <code className="po-upload-error-code">{outcome.errorCode}</code>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

/** Stage indicators come from the server's outcome, never an estimated percentage or timer. */
function ExtractionSteps({ outcome }: { outcome: DocumentUploadOutcome }) {
    const { t } = useTranslation(commonNamespace);
    const stages = ['identify', 'extract'] as const;
    return (
        <ol className="po-upload-steps" aria-label={t('requests.upload.progress')}>
            {stages.map((stage, index) => {
                const isFailed = outcome.kind === 'failed' && outcome.stage === stage;
                const isCurrent =
                    (stage === 'identify' && outcome.kind === 'identifying') ||
                    (stage === 'extract' && outcome.kind === 'extracting');
                const isComplete =
                    outcome.kind === 'ready' ||
                    (stage === 'identify' &&
                        (outcome.kind === 'extracting' || (outcome.kind === 'failed' && outcome.stage === 'extract')));
                const state = isFailed ? 'failed' : isComplete ? 'complete' : isCurrent ? 'current' : 'pending';
                const retryWaiting = isCurrent && 'retryWaiting' in outcome && outcome.retryWaiting;
                return (
                    <li key={stage} data-state={state} aria-current={isCurrent ? 'step' : undefined}>
                        <span className="po-upload-step-icon" aria-hidden="true">
                            {isComplete ? (
                                <CheckCircle2 size={17} />
                            ) : isFailed ? (
                                <AlertTriangle size={17} />
                            ) : retryWaiting ? (
                                <Clock3 size={17} />
                            ) : isCurrent ? (
                                <Spinner size="sm" />
                            ) : (
                                index + 1
                            )}
                        </span>
                        {t(`requests.upload.steps.${stage}`)}
                        <span className="po-upload-step-status">
                            {t(`requests.upload.steps.${retryWaiting ? 'retry' : state}`)}
                        </span>
                    </li>
                );
            })}
        </ol>
    );
}
