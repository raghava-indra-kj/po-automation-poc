import { Button, Label, Modal, Spinner, TextArea, TextField } from '@heroui/react';
import { AlertTriangle, CircleAlert, XCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';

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
                    <Modal.Dialog aria-label={t('review.decision.reject.title')} className="po-review-decision-dialog">
                        <Modal.Header className="po-review-decision-header">
                            <Modal.Heading>{t('review.decision.reject.title')}</Modal.Heading>
                            {!isPending && <Modal.CloseTrigger />}
                        </Modal.Header>
                        <Modal.Body className="po-review-decision-body">
                            {isDirty && (
                                <p className="po-review-decision-warning">
                                    <AlertTriangle size={17} aria-hidden="true" />
                                    {t('review.decision.reject.discardEdits')}
                                </p>
                            )}
                            <TextField
                                className="po-review-reject-field"
                                isReadOnly={isPending}
                                isInvalid={Boolean(validationError)}
                                isRequired
                                validationBehavior="aria"
                            >
                                <Label htmlFor="po-reject-reason" className="po-review-reject-label">
                                    {t('review.decision.reject.reason')}
                                </Label>
                                <TextArea
                                    id="po-reject-reason"
                                    variant="secondary"
                                    rows={3}
                                    autoFocus
                                    placeholder={t('review.decision.reject.placeholder')}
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
                                    <CircleAlert size={16} aria-hidden="true" />
                                    {validationError}
                                </p>
                            )}
                            {error && (
                                <p className="po-review-decision-error" role="alert">
                                    <CircleAlert size={16} aria-hidden="true" />
                                    {error}
                                </p>
                            )}
                        </Modal.Body>
                        <Modal.Footer className="po-review-decision-footer">
                            <Button size="sm" variant="secondary" onPress={onClose} isDisabled={isPending}>
                                {t('review.decision.cancel')}
                            </Button>
                            <Button size="sm" variant="danger" onPress={onConfirm} isDisabled={isPending} isPending={isPending}>
                                {isPending ? <Spinner size="sm" /> : <XCircle size={16} aria-hidden="true" />}
                                {t(isPending ? 'review.decision.reject.rejecting' : 'review.decision.reject.confirm')}
                            </Button>
                        </Modal.Footer>
                    </Modal.Dialog>
                </Modal.Container>
            </Modal.Backdrop>
        </Modal>
    );
}
