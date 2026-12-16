import { Button, Modal, Spinner } from '@heroui/react';
import { CircleAlert, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ProductSummary } from '@/infra/api/po-automation/contracts/products';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { DialogSubject } from '@/ui/components/dialog-subject';
import { ProductImage } from './product-image';

export function ProductDeleteDialog({
    product,
    isPending,
    error,
    onClose,
    onConfirm,
}: {
    product: ProductSummary | null;
    isPending: boolean;
    error: string | null;
    onClose: () => void;
    onConfirm: () => void;
}) {
    const { t } = useTranslation(commonNamespace);
    return (
        <Modal>
            <Modal.Backdrop
                isOpen={product !== null}
                onOpenChange={(open) => {
                    if (!open && !isPending) onClose();
                }}
                isDismissable={!isPending}
                isKeyboardDismissDisabled={isPending}
            >
                <Modal.Container size="sm" placement="center">
                    <Modal.Dialog aria-label={t('products.delete.title')} className="po-products-dialog">
                        <Modal.Header className="po-products-dialog-header">
                            <Modal.Heading>{t('products.delete.title')}</Modal.Heading>
                            {!isPending && <Modal.CloseTrigger />}
                        </Modal.Header>
                        <Modal.Body className="po-products-dialog-body">
                            {product && (
                                <>
                                    <DialogSubject
                                        tone="danger"
                                        leading={<ProductImage url={product.imageUrl} />}
                                        title={product.name}
                                        detail={`SKU ${product.sku}`}
                                    />
                                    <p className="po-dialog-note">{t('products.delete.description')}</p>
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
                                {t('products.actions.cancel')}
                            </Button>
                            <Button
                                size="sm"
                                variant="danger"
                                onPress={onConfirm}
                                isDisabled={isPending}
                                isPending={isPending}
                            >
                                {isPending ? <Spinner size="sm" /> : <Trash2 size={16} aria-hidden="true" />}
                                {t(isPending ? 'products.delete.deleting' : 'products.delete.confirm')}
                            </Button>
                        </Modal.Footer>
                    </Modal.Dialog>
                </Modal.Container>
            </Modal.Backdrop>
        </Modal>
    );
}
