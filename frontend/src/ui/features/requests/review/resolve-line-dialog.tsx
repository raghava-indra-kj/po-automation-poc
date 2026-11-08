import type { TFunction } from 'i18next';
import { useId, useState } from 'react';
import { Button, Input, Label, Modal, Spinner, TextArea, TextField } from '@heroui/react';
import { CircleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { POItem } from '@/infra/api/po-automation/contracts/common';
import type { LineCheck } from '@/infra/api/po-automation/contracts/line-checks';
import type { RequestDetails } from '@/infra/api/po-automation/contracts/requests';
import type { LineIssue, ResolutionAction } from '@/infra/api/po-automation/contracts/resolutions';
import { formatINRAmount } from '@/core/formatting/currency';
import { trimDecimal } from '@/core/formatting/decimal';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { useProductsList } from '@/ui/features/products/products-queries';
import { ProductImage } from '../../products/components/product-image';
import { DialogSubject } from '@/ui/components/dialog-subject';
import { formatRequestQuantity } from '../requests-format';
import { resolutionActionKey } from './resolution-history';
import { conversionUnitLabel } from './unit-conversion-format';

export type ResolveTarget = { lineNumber: number; issue: LineIssue; action: ResolutionAction };

/** Confirms one resolution action; mapping a product also asks which product, and overrides can record a note. */
export function ResolveLineDialog({
    target,
    request,
    isPending,
    error,
    onClose,
    onConfirm,
}: {
    target: ResolveTarget | null;
    request: RequestDetails | undefined;
    isPending: boolean;
    error: string | null;
    onClose: () => void;
    onConfirm: (productId: number | null, note: string | null) => void;
}) {
    const { t } = useTranslation(commonNamespace);
    const item = request?.po.items.find((line) => line.lineNumber === target?.lineNumber);
    const check = request?.lineChecks.find((line) => line.lineNumber === target?.lineNumber);
    const unit = check?.productUom ? conversionUnitLabel(t, check.productUom, 2) : '—';
    const title = target ? t(`review.resolutions.actions.${resolutionActionKey[target.action]}`, { unit }) : '';
    return (
        <Modal>
            <Modal.Backdrop
                isOpen={target !== null}
                onOpenChange={(open) => {
                    if (!open && !isPending) onClose();
                }}
                isDismissable={!isPending}
                isKeyboardDismissDisabled={isPending}
            >
                <Modal.Container size="sm" placement="center" scroll="inside">
                    <Modal.Dialog
                        aria-label={title}
                        className={`po-review-decision-dialog${target?.action === 'MAP_PRODUCT' ? ' is-picker' : ''}`}
                    >
                        <Modal.Header className="po-review-decision-header">
                            <Modal.Heading>{title}</Modal.Heading>
                            {!isPending && <Modal.CloseTrigger />}
                        </Modal.Header>
                        {target && (
                            // Remount per target so the product choice always starts empty.
                            <ResolveLineForm
                                key={`${target.lineNumber}-${target.issue}-${target.action}`}
                                target={target}
                                item={item}
                                check={check}
                                productImageUrl={target ? request?.productImages[target.lineNumber] : undefined}
                                isPending={isPending}
                                error={error}
                                onClose={onClose}
                                onConfirm={onConfirm}
                            />
                        )}
                    </Modal.Dialog>
                </Modal.Container>
            </Modal.Backdrop>
        </Modal>
    );
}

/** What the action will change on the line, in the line's own values; null when the picker says it all. */
function lineChange(
    t: TFunction<'common'>,
    target: ResolveTarget,
    item: POItem | undefined,
    check: LineCheck | undefined,
): string | null {
    const quantity = formatRequestQuantity(item?.quantity ?? null, item?.uom ?? null);
    switch (target.action) {
        case 'USE_OUR_PRICE':
            return t('review.resolutions.change.useOurPrice', {
                from: formatINRAmount(item?.unitPrice ?? null, 4),
                to: formatINRAmount(check?.expectedUnitPrice ?? null),
            });
        case 'APPLY_ROUNDED_QTY':
            return t('review.resolutions.change.quantity', {
                from: quantity,
                to: formatRequestQuantity(check?.suggestedQuantity ?? null, item?.uom ?? null),
            });
        case 'ROUND_UP_TO_ONE_SHIPPER':
            return t('review.resolutions.change.quantity', {
                from: quantity,
                to: formatRequestQuantity(check?.shipperSize?.toString() ?? null, item?.uom ?? null),
            });
        case 'KEEP_AS_ORDERED':
            return t('review.resolutions.change.keepAsOrdered', { quantity });
        case 'USE_OUR_TAX_RATE':
            return t('review.resolutions.change.useOurTaxRate', {
                from: item?.taxRate ? `${trimDecimal(item.taxRate)}%` : '—',
                to: `${trimDecimal(check?.expectedTaxRate ?? '—')}%`,
            });
        case 'USE_OUR_UNIT':
            return t('review.resolutions.change.useOurUnit', {
                unit: check?.productUom ? conversionUnitLabel(t, check.productUom, 2) : '—',
            });
        case 'REMOVE_LINE':
            return t('review.resolutions.change.removeLine', { number: target.lineNumber });
        default:
            return null;
    }
}

function ResolveLineForm({
    target,
    item,
    check,
    productImageUrl,
    isPending,
    error,
    onClose,
    onConfirm,
}: {
    target: ResolveTarget;
    item: POItem | undefined;
    check: LineCheck | undefined;
    productImageUrl: string | undefined;
    isPending: boolean;
    error: string | null;
    onClose: () => void;
    onConfirm: (productId: number | null, note: string | null) => void;
}) {
    const { t } = useTranslation(commonNamespace);
    const noteId = useId();
    const [note, setNote] = useState('');
    const [productId, setProductId] = useState<number | null>(null);
    // Only keeping a quantity as ordered or removing a line needs a recorded reason.
    const asksNote = ['KEEP_AS_ORDERED', 'REMOVE_LINE'].includes(target.action);
    const mapping = target.action === 'MAP_PRODUCT';
    const actionKey = resolutionActionKey[target.action];
    const unit = check?.productUom ? conversionUnitLabel(t, check.productUom, 2) : '—';
    const change = lineChange(t, target, item, check);
    return (
        <>
            <Modal.Body className="po-review-decision-body">
                {/* The line as the PO states it, so the reviewer knows what the action applies to. */}
                <DialogSubject
                    tone={target.action === 'REMOVE_LINE' ? 'danger' : 'neutral'}
                    leading={<ProductImage size="sm" url={productImageUrl} />}
                    title={
                        item?.description ||
                        item?.productCode ||
                        t('review.resolutions.context', { number: target.lineNumber })
                    }
                    detail={[
                        t('review.resolutions.context', { number: target.lineNumber }),
                        item?.productCode,
                        item?.quantity ? formatRequestQuantity(item.quantity, item.uom) : null,
                    ]
                        .filter(Boolean)
                        .join(' · ')}
                />
                {change && <p className="po-resolve-change">{change}</p>}
                {mapping && <ProductPicker selected={productId} onSelect={setProductId} isDisabled={isPending} />}
                {asksNote && (
                    <TextField className="po-review-reject-field" isReadOnly={isPending}>
                        <Label htmlFor={noteId} className="po-review-reject-label">
                            {t('review.resolutions.noteLabel')}
                        </Label>
                        <TextArea
                            id={noteId}
                            variant="secondary"
                            rows={2}
                            maxLength={2000}
                            placeholder={t('review.resolutions.notePlaceholder')}
                            value={note}
                            readOnly={isPending}
                            onChange={(event) => setNote(event.target.value)}
                        />
                    </TextField>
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
                    variant={target.action === 'REMOVE_LINE' ? 'danger' : 'primary'}
                    isDisabled={isPending || (mapping && productId === null)}
                    isPending={isPending}
                    onPress={() => onConfirm(mapping ? productId : null, asksNote ? note.trim() || null : null)}
                >
                    {isPending && <Spinner size="sm" />}
                    {t(isPending ? 'review.resolutions.applying' : `review.resolutions.actions.${actionKey}`, { unit })}
                </Button>
            </Modal.Footer>
        </>
    );
}

function ProductPicker({
    selected,
    onSelect,
    isDisabled,
}: {
    selected: number | null;
    onSelect: (id: number) => void;
    isDisabled: boolean;
}) {
    const { t } = useTranslation(commonNamespace);
    const [search, setSearch] = useState('');
    const products = useProductsList({ page: 1, search: search.trim() });
    const items = products.data?.items ?? [];
    return (
        <fieldset className="po-resolve-products" disabled={isDisabled}>
            <legend className="label--required">{t('review.resolutions.pickProduct')}</legend>
            <Input
                type="search"
                variant="secondary"
                aria-label={t('products.filters.search')}
                placeholder={t('products.filters.searchPlaceholder')}
                value={search}
                maxLength={200}
                onChange={(event) => setSearch(event.target.value)}
            />
            {products.isPending ? (
                <p role="status">{t('products.table.loading')}</p>
            ) : items.length === 0 ? (
                <p className="po-resolve-empty">
                    {search.trim()
                        ? t('review.resolutions.noProductsMatch', { search: search.trim() })
                        : t('review.resolutions.noProducts')}
                </p>
            ) : (
                <ul>
                    {items.map((product) => (
                        <li key={product.id}>
                            <label>
                                <input
                                    type="radio"
                                    name="resolve-product"
                                    checked={selected === product.id}
                                    onChange={() => onSelect(product.id)}
                                />
                                <ProductImage size="sm" url={product.imageUrl} />
                                {/* Name first; the SKU is the quieter second line, like a customer's GSTIN. */}
                                <span className="po-resolve-option-text">
                                    <strong>{product.name}</strong>
                                    <small>{product.sku}</small>
                                </span>
                            </label>
                        </li>
                    ))}
                </ul>
            )}
        </fieldset>
    );
}
