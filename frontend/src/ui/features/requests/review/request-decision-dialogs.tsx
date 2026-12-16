import { DialogSubject } from '@/ui/components/dialog-subject';
import { Button, Label, Modal, Spinner, TextArea, TextField } from '@heroui/react';
import { AlertTriangle, CircleAlert, ExternalLink, FileText, XCircle } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';
import type { DuplicateOrder } from '@/infra/api/po-automation/contracts/requests';
import { Link } from 'react-router';

export function DuplicateOrderDialog({
    order,
    isPending,
    error,
    onClose,
    onConfirm,
}: {
    order: DuplicateOrder | null;
    isPending: boolean;
    error: string | null;
    onClose: () => void;
    onConfirm: () => void;
}) {
    const { t } = useTranslation(commonNamespace);
    const descriptionId = useId();
    const consequenceId = useId();
    return (
        <Modal>
            <Modal.Backdrop
                isOpen={order !== null}
                onOpenChange={(open) => {
                    if (!open && !isPending) onClose();
                }}
                isDismissable={!isPending}
                isKeyboardDismissDisabled={isPending}
            >
                <Modal.Container size="sm" placement="center">
                    <Modal.Dialog
                        aria-label={t('review.decision.duplicate.title')}
                        aria-describedby={`${descriptionId} ${consequenceId}`}
                        className="po-review-decision-dialog po-review-duplicate-dialog"
                    >
                        <Modal.Header className="po-review-decision-header">
                            <div className="po-review-duplicate-heading">
                                <span className="po-review-duplicate-icon">
                                    <AlertTriangle size={19} aria-hidden="true" />
                                </span>
                                <Modal.Heading>{t('review.decision.duplicate.title')}</Modal.Heading>
                            </div>
                            {!isPending && <Modal.CloseTrigger />}
                        </Modal.Header>
                        <Modal.Body className="po-review-decision-body">
                            <p id={descriptionId} className="po-review-duplicate-description">
                                {t('review.decision.duplicate.description')}
                            </p>
                            {order && (
                                <section
                                    className="po-review-duplicate-order"
                                    aria-label={t('review.decision.duplicate.existingOrder')}
                                >
                                    <span className="po-review-duplicate-label">
                                        {t('review.decision.duplicate.existingOrder')}
                                    </span>
                                    <div className="po-review-duplicate-identity">
                                        <FileText size={18} aria-hidden="true" />
                                        <div>
                                            <strong>{order.poNumber}</strong>
                                            <span>{order.customerName}</span>
                                        </div>
                                    </div>
                                    <Link
                                        className="po-review-duplicate-view"
                                        to={`/purchase-orders/${order.id}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                    >
                                        {t('review.decision.duplicate.view')}
                                        <ExternalLink size={14} aria-hidden="true" />
                                    </Link>
                                </section>
                            )}
                            <p id={consequenceId} className="po-review-duplicate-consequence">
                                {t('review.decision.duplicate.consequence')}
                            </p>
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
                            <Button
                                size="sm"
                                variant="primary"
                                onPress={onConfirm}
                                isDisabled={isPending}
                                isPending={isPending}
                            >
                                {isPending && <Spinner size="sm" />}
                                {t(
                                    isPending
                                        ? 'review.decision.accept.accepting'
                                        : 'review.decision.duplicate.confirm',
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
    subject,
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
    /** The PO being rejected: customer name and PO number. */
    subject?: { title: string; detail?: string };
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
                            {subject && <DialogSubject tone="danger" title={subject.title} detail={subject.detail} />}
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
                            <Button
                                size="sm"
                                variant="danger"
                                onPress={onConfirm}
                                isDisabled={isPending}
                                isPending={isPending}
                            >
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
