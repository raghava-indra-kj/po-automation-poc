import { Button, Modal, Spinner } from '@heroui/react';
import { CircleAlert, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { CustomerSummary } from '@/infra/api/po-automation/contracts/customers';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { DialogSubject } from '@/ui/components/dialog-subject';

export function CustomerDeleteDialog({
    customer,
    isPending,
    error,
    onClose,
    onConfirm,
}: {
    customer: CustomerSummary | null;
    isPending: boolean;
    error: string | null;
    onClose: () => void;
    onConfirm: () => void;
}) {
    const { t } = useTranslation(commonNamespace);
    return (
        <Modal>
            <Modal.Backdrop
                isOpen={customer !== null}
                onOpenChange={(open) => {
                    if (!open && !isPending) onClose();
                }}
                isDismissable={!isPending}
                isKeyboardDismissDisabled={isPending}
            >
                <Modal.Container size="sm" placement="center">
                    <Modal.Dialog aria-label={t('customers.delete.title')} className="po-products-dialog">
                        <Modal.Header className="po-products-dialog-header">
                            <Modal.Heading>{t('customers.delete.title')}</Modal.Heading>
                            {!isPending && <Modal.CloseTrigger />}
                        </Modal.Header>
                        <Modal.Body className="po-products-dialog-body">
                            {customer && (
                                <>
                                    <DialogSubject
                                        tone="danger"
                                        title={customer.name}
                                        detail={t('customers.delete.addresses', { count: customer.addressCount })}
                                    />
                                    <p className="po-dialog-note">{t('customers.delete.description')}</p>
                                </>
                            )}
                            {error && (
                                <p className="po-products-form-error" role="alert">
                                    <CircleAlert size={16} aria-hidden="true" />
                                    {error}
                                </p>
                            )}
                        </Modal.Body>
                        <Modal.Footer className="po-products-dialog-footer">
                            <Button size="sm" variant="secondary" onPress={onClose} isDisabled={isPending}>
                                {t('customers.actions.cancel')}
                            </Button>
                            <Button
                                size="sm"
                                variant="danger"
                                onPress={onConfirm}
                                isDisabled={isPending}
                                isPending={isPending}
                            >
                                {isPending ? <Spinner size="sm" /> : <Trash2 size={16} aria-hidden="true" />}
                                {t(isPending ? 'customers.delete.deleting' : 'customers.delete.confirm')}
                            </Button>
                        </Modal.Footer>
                    </Modal.Dialog>
                </Modal.Container>
            </Modal.Backdrop>
        </Modal>
    );
}
