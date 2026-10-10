import { useEffect, useId, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { Button, Modal, Spinner } from '@heroui/react';
import { AlertTriangle, CheckCircle2, FileText, UploadCloud, XCircle } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { formatBinaryFileSize } from '@/core/formatting/file-size';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { getSafeErrorMessage } from '@/ui/components/get-safe-error-message';
import { poQueryKeys } from '@/ui/query/po-query-keys';
import { getDocumentUploadOutcome, type DocumentUploadOutcome } from '../upload/document-upload-state';
import { MAX_PO_UPLOAD_BYTES, validatePOUpload, type UploadValidationIssue } from '../upload/upload-file-validation';
import { useDocumentUploadStatus, useUploadDocument } from '../upload/use-document-upload';
import { NewPurchaseOrderButton } from './new-purchase-order-button';
import '../upload/upload.css';

const issueKey: Record<UploadValidationIssue, string> = {
    missing: 'requests.upload.errors.missing',
    multiple: 'requests.upload.errors.multiple',
    empty: 'requests.upload.errors.empty',
    tooLarge: 'requests.upload.errors.tooLarge',
    unsupported: 'requests.upload.errors.unsupported',
    mismatch: 'requests.upload.errors.mismatch',
};

/** File selection is native; dialog and action buttons use HeroUI v3 primitives. */
export function UploadPODialog({ initiallyOpen = false }: { initiallyOpen?: boolean }) {
    const { t } = useTranslation(commonNamespace);
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const inputId = useId();
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [isOpen, setIsOpen] = useState(initiallyOpen);
    const [file, setFile] = useState<File | null>(null);
    const [issue, setIssue] = useState<UploadValidationIssue | null>(null);
    const [dragOver, setDragOver] = useState(false);
    const [documentId, setDocumentId] = useState<number | null>(null);
    const invalidatedRef = useRef('');
    const uploadInFlightRef = useRef(false);
    const upload = useUploadDocument();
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

    function selectFiles(files: FileList | File[] | null) {
        if (!files || files.length === 0) return;
        if (files.length !== 1) {
            setIssue('multiple');
            setFile(null);
            return;
        }
        const candidate = files[0];
        const problem = validatePOUpload(candidate);
        setIssue(problem);
        setFile(problem ? null : candidate);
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
        if (documentId !== null || upload.isPending) return;
        selectFiles(event.dataTransfer.files);
    }

    function resetForAnotherUpload() {
        setFile(null);
        setIssue(null);
        setDocumentId(null);
        setDragOver(false);
        upload.reset();
        invalidatedRef.current = '';
        if (fileInputRef.current) fileInputRef.current.value = '';
    }

    function submit() {
        const error = validatePOUpload(file);
        if (error) {
            setIssue(error);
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

    function handleOpenChange(nextOpen: boolean) {
        if (!nextOpen && (upload.isPending || uploadInFlightRef.current)) return;
        setIsOpen(nextOpen);
    }

    function openRequest(requestId: number) {
        if (requestId <= 0) return;
        setIsOpen(false);
        navigate(`/requests/${requestId}`);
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
                isDismissable={!upload.isPending}
                isKeyboardDismissDisabled={upload.isPending}
            >
                <Modal.Container size="md" placement="center" scroll="inside" className="po-upload-modal-container">
                    <Modal.Dialog aria-label={t('requests.upload.title')} className="po-upload-modal-dialog">
                        <Modal.Header className="po-upload-modal-header">
                            <div className="po-upload-modal-heading">
                                <Modal.Heading>{t('requests.upload.title')}</Modal.Heading>
                                <p>{t('requests.upload.description')}</p>
                            </div>
                            {!upload.isPending && <Modal.CloseTrigger />}
                        </Modal.Header>
                        <Modal.Body className="po-upload-modal-body">
                            {!isTracking ? (
                                <div className="po-upload-selection">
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
                                        <input
                                            ref={fileInputRef}
                                            id={inputId}
                                            type="file"
                                            className="po-upload-file-input"
                                            accept=".pdf,.docx,.xlsx"
                                            aria-label={t('requests.upload.chooseFile')}
                                            onChange={handleFileChange}
                                            disabled={upload.isPending}
                                        />
                                        <label htmlFor={inputId} className="po-upload-file-label">
                                            <span className="po-upload-file-icon">
                                                <UploadCloud size={23} aria-hidden="true" />
                                            </span>
                                            <strong>{t('requests.upload.chooseFile')}</strong>
                                            <span>{t('requests.upload.dropHint')}</span>
                                        </label>
                                    </div>
                                    <p className="po-upload-file-hint">
                                        {t('requests.upload.allowedTypes', {
                                            maxSize: formatBinaryFileSize(MAX_PO_UPLOAD_BYTES),
                                        })}
                                    </p>
                                    {file && (
                                        <div
                                            className="po-upload-selected-file"
                                            aria-label={t('requests.upload.selectedFile')}
                                        >
                                            <FileText size={19} aria-hidden="true" />
                                            <span className="po-upload-selected-name" title={file.name}>
                                                {file.name}
                                            </span>
                                            <small>{formatBinaryFileSize(file.size)}</small>
                                        </div>
                                    )}
                                    {issue && (
                                        <p className="po-upload-inline-error" role="alert">
                                            {t(issueKey[issue])}
                                        </p>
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
                            <Button
                                variant="secondary"
                                onPress={() => handleOpenChange(false)}
                                isDisabled={upload.isPending}
                            >
                                {isTracking ? t('requests.upload.close') : t('requests.upload.cancel')}
                            </Button>
                            {!isTracking ? (
                                <Button
                                    variant="primary"
                                    onPress={submit}
                                    isDisabled={!file || upload.isPending}
                                    isPending={upload.isPending}
                                >
                                    {t(upload.isPending ? 'requests.upload.uploading' : 'requests.upload.submit')}
                                </Button>
                            ) : (
                                <>
                                    {(isTerminal || tracking.isError) && (
                                        <Button variant="secondary" onPress={resetForAnotherUpload}>
                                            {t('requests.upload.another')}
                                        </Button>
                                    )}
                                    {outcome?.kind === 'ready' && (
                                        <Button variant="primary" onPress={() => openRequest(outcome.requestId)}>
                                            {t('requests.upload.reviewRequest')}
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
    const phaseLabel =
        outcome?.kind === 'identifying'
            ? t(outcome.retryWaiting ? 'requests.upload.waitingRetry' : 'requests.upload.identifying')
            : t(
                  outcome?.kind === 'extracting' && outcome.retryWaiting
                      ? 'requests.upload.waitingRetry'
                      : 'requests.upload.extracting',
              );

    return (
        <div className="po-upload-tracking" aria-live="polite" aria-atomic="true">
            {statusFilename && (
                <div className="po-upload-tracking-file">
                    <FileText size={16} aria-hidden="true" /> {statusFilename}
                </div>
            )}
            {isError ? (
                <div className="po-upload-outcome po-upload-outcome--error" role="alert">
                    <AlertTriangle size={23} aria-hidden="true" />
                    <h3>{t('requests.upload.statusUnavailableTitle')}</h3>
                    <p>{safeError || t('requests.upload.statusUnavailableDescription')}</p>
                    <Button size="sm" variant="secondary" onPress={onRetry}>
                        {t('feedback.retry')}
                    </Button>
                </div>
            ) : isLoading || !outcome || isProcessing ? (
                <div className="po-upload-outcome" role="status">
                    <Spinner size="lg" aria-label={t('requests.upload.processing')} />
                    <h3>{!outcome ? t('requests.upload.processing') : phaseLabel}</h3>
                    <p>{t('requests.upload.backgroundHint')}</p>
                </div>
            ) : outcome.kind === 'notPO' ? (
                <div className="po-upload-outcome po-upload-outcome--neutral" role="status">
                    <XCircle size={26} aria-hidden="true" />
                    <h3>{t('requests.upload.notPoTitle')}</h3>
                    <p>{t('requests.upload.notPoDescription')}</p>
                </div>
            ) : outcome.kind === 'ready' ? (
                <div className="po-upload-outcome po-upload-outcome--success" role="status">
                    <CheckCircle2 size={26} aria-hidden="true" />
                    <h3>{t('requests.upload.readyTitle')}</h3>
                    <p>{t('requests.upload.readyDescription')}</p>
                </div>
            ) : (
                <div className="po-upload-outcome po-upload-outcome--error" role="alert">
                    <AlertTriangle size={26} aria-hidden="true" />
                    <h3>
                        {t(outcome.kind === 'failed' ? 'requests.upload.failedTitle' : 'requests.upload.invalidTitle')}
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
            )}
        </div>
    );
}
