import { Button, Label, Modal, Spinner, TextArea, TextField } from '@heroui/react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';

/** Confirmation is separate from the editor: no nested card or duplicated footer padding. */
export function AcceptRequestDialog({
    isOpen,
    isPending,
    hasUnsavedChanges,
    phase,
    error,
    onClose,
    onConfirm,
}: {
    isOpen: boolean;
    isPending: boolean;
    hasUnsavedChanges: boolean;
    phase: 'saving' | 'accepting' | null;
    error: string | null;
    onClose: () => void;
    onConfirm: () => void;
}) {
    const { t } = useTranslation(commonNamespace);
    return (
        <Modal>
            <Modal.Backdrop
                isOpen={isOpen}
                onOpenChange={(open) => {
                    if (!open && !isPending) onClose();
                }}
                isDismissable={!isPending}
                isKeyboardDismissDisabled={isPending}
            >
                <Modal.Container size="sm" placement="center">
                    <Modal.Dialog aria-label={t('review.decision.accept.title')}>
                        <Modal.Header>
                            <Modal.Heading>{t('review.decision.accept.title')}</Modal.Heading>
                        </Modal.Header>
                        <Modal.Body>
                            <p className="po-review-decision-description">{t('review.decision.accept.description')}</p>
                            {hasUnsavedChanges && (
                                <p className="po-review-decision-note">
                                    <CheckCircle2 size={17} aria-hidden="true" />
                                    {t('review.decision.accept.saveFirst')}
                                </p>
                            )}
                            {error && (
                                <p className="po-review-decision-error" role="alert">
                                    {error}
                                </p>
                            )}
                        </Modal.Body>
                        <Modal.Footer>
                            <Button variant="secondary" onPress={onClose} isDisabled={isPending}>
                                {t('review.decision.cancel')}
                            </Button>
                            <Button variant="primary" onPress={onConfirm} isDisabled={isPending} isPending={isPending}>
                                {isPending ? <Spinner size="sm" /> : <CheckCircle2 size={16} aria-hidden="true" />}
                                {t(
                                    phase === 'saving' && isPending
                                        ? 'review.decision.accept.saving'
                                        : isPending
                                          ? 'review.decision.accept.accepting'
                                          : 'review.decision.accept.confirm',
                                )}
                            </Button>
                        </Modal.Footer>
                    </Modal.Dialog>
                </Modal.Container>
            </Modal.Backdrop>
        </Modal>
    );
}

export function RejectRequestDialog({
    isOpen,
    isPending,
    isDirty,
    reason,
    error,
    validationError,
    onReasonChange,
    onClose,
    onConfirm,
}: {
    isOpen: boolean;
    isPending: boolean;
    isDirty: boolean;
    reason: string;
    error: string | null;
    validationError: string | null;
    onReasonChange: (reason: string) => void;
    onClose: () => void;
    onConfirm: () => void;
}) {
    const { t } = useTranslation(commonNamespace);
    return (
        <Modal>
            <Modal.Backdrop
                isOpen={isOpen}
                onOpenChange={(open) => {
                    if (!open && !isPending) onClose();
                }}
                isDismissable={!isPending}
                isKeyboardDismissDisabled={isPending}
            >
                <Modal.Container size="sm" placement="center">
                    <Modal.Dialog aria-label={t('review.decision.reject.title')}>
                        <Modal.Header>
                            <Modal.Heading>{t('review.decision.reject.title')}</Modal.Heading>
                        </Modal.Header>
                        <Modal.Body>
                            <p className="po-review-decision-description">{t('review.decision.reject.description')}</p>
                            {isDirty && (
                                <p className="po-review-decision-note po-review-decision-note--warning">
                                    <AlertTriangle size={17} aria-hidden="true" />
                                    {t('review.decision.reject.discardEdits')}
                                </p>
                            )}
                            <TextField
                                className="po-review-reject-field"
                                isReadOnly={isPending}
                                isInvalid={Boolean(validationError)}
                            >
                                <Label htmlFor="po-reject-reason" className="po-review-reject-label">
                                    {t('review.decision.reject.reason')}
                                </Label>
                                <TextArea
                                    id="po-reject-reason"
                                    variant="secondary"
                                    rows={4}
                                    maxLength={1000}
                                    value={reason}
                                    readOnly={isPending}
                                    aria-describedby={validationError ? 'po-reject-reason-error' : undefined}
                                    className="po-review-reject-reason"
                                    onChange={(event) => onReasonChange(event.target.value)}
                                />
                            </TextField>
                            {validationError && (
                                <p id="po-reject-reason-error" className="po-review-decision-error" role="alert">
                                    {validationError}
                                </p>
                            )}
                            {error && (
                                <p className="po-review-decision-error" role="alert">
                                    {error}
                                </p>
                            )}
                        </Modal.Body>
                        <Modal.Footer>
                            <Button variant="secondary" onPress={onClose} isDisabled={isPending}>
                                {t('review.decision.cancel')}
                            </Button>
                            <Button variant="danger" onPress={onConfirm} isDisabled={isPending} isPending={isPending}>
                                {isPending ? <Spinner size="sm" /> : <AlertTriangle size={16} aria-hidden="true" />}
                                {t(isPending ? 'review.decision.reject.rejecting' : 'review.decision.reject.confirm')}
                            </Button>
                        </Modal.Footer>
                    </Modal.Dialog>
                </Modal.Container>
            </Modal.Backdrop>
        </Modal>
    );
}
