import type { TFunction } from 'i18next';
import { useId, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button, Input, Label, ListBox, Modal, Select, Spinner, TextArea, TextField, Tooltip } from '@heroui/react';
import { CircleAlert, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { POItem } from '@/infra/api/po-automation/contracts/common';
import type { LineCheck } from '@/infra/api/po-automation/contracts/line-checks';
import type { RequestDetails } from '@/infra/api/po-automation/contracts/requests';
import type { LineIssue, ResolutionAction } from '@/infra/api/po-automation/contracts/resolutions';
import { suggestLineProducts } from '@/infra/api/po-automation/requests';
import { ApiError } from '@/infra/api/api-error';
import { formatINRAmount } from '@/core/formatting/currency';
import { trimDecimal } from '@/core/formatting/decimal';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { useProduct, useProductsList } from '@/ui/features/products/products-queries';
import { ProductImage } from '../../products/components/product-image';
import { DialogSubject } from '@/ui/components/dialog-subject';
import { formatRequestQuantity } from '../requests-format';
import { resolutionActionKey } from './resolution-history';
import { conversionUnitLabel, formatConversionAmount } from './unit-conversion-format';

export type ResolveTarget = { lineNumber: number; issue: LineIssue; action: ResolutionAction };

/** Confirms one resolution action; mapping a product also asks which product, and overrides can record a note. */
/** The line restated by the reviewer in one of the product's units. */
export type ConvertTo = { unit: string; quantity: string };

/** Pick one of the product's units and enter the quantity the PO means; the preview shows the converted line. */
function ConvertToOurUnit({
    productId,
    item,
    value,
    onChange,
    isDisabled,
}: {
    productId: number;
    item: POItem | undefined;
    value: ConvertTo;
    onChange: (value: ConvertTo) => void;
    isDisabled: boolean;
}) {
    const { t } = useTranslation(commonNamespace);
    const quantityId = useId();
    const product = useProduct(productId).data;
    if (!product) return <Spinner size="sm" />;
    const units = [
        { unit: product.uom, factor: 1 },
        ...product.unitConversions.map((rule) => ({ unit: rule.alternateUnit, factor: Number(rule.factor) })),
    ];
    const chosen = units.find((option) => option.unit === value.unit) ?? units[0];
    const standard = Number(value.quantity) * chosen.factor;
    const amount =
        item?.lineAmount ??
        (item?.quantity && item.unitPrice ? String(Number(item.quantity) * Number(item.unitPrice)) : null);
    const target = standard > 0 ? formatConversionAmount(t, String(standard), product.uom) : null;
    return (
        <div className="po-convert-unit">
            <p className="po-convert-unit-hint">{t('review.resolutions.convert.hint')}</p>
            <div className="po-convert-unit-row">
                <TextField className="po-convert-unit-quantity" isReadOnly={isDisabled}>
                    <Label htmlFor={quantityId}>{t('review.resolutions.convert.quantity')}</Label>
                    <Input
                        id={quantityId}
                        variant="secondary"
                        inputMode="decimal"
                        value={value.quantity}
                        maxLength={18}
                        placeholder={t('review.resolutions.convert.quantityPlaceholder')}
                        onChange={(event) => onChange({ ...value, quantity: event.target.value })}
                    />
                </TextField>
                <Select
                    className="po-convert-unit-select"
                    aria-label={t('review.resolutions.convert.unit')}
                    value={chosen.unit}
                    isDisabled={isDisabled}
                    onChange={(unit) => onChange({ ...value, unit: String(unit) })}
                >
                    <Label>{t('review.resolutions.convert.unit')}</Label>
                    <Select.Trigger>
                        <Select.Value />
                        <Select.Indicator />
                    </Select.Trigger>
                    <Select.Popover>
                        <ListBox>
                            {units.map((option) => {
                                const label =
                                    option.factor === 1 && option.unit === product.uom
                                        ? t('review.resolutions.convert.ourUnit', { unit: option.unit })
                                        : t('review.resolutions.convert.otherUnit', {
                                              unit: option.unit,
                                              factor: trimDecimal(String(option.factor)),
                                              standard: product.uom,
                                          });
                                return (
                                    <ListBox.Item id={option.unit} key={option.unit} textValue={label}>
                                        <Label>{label}</Label>
                                        <ListBox.ItemIndicator />
                                    </ListBox.Item>
                                );
                            })}
                        </ListBox>
                    </Select.Popover>
                </Select>
            </div>
            {target && (
                <p className="po-convert-unit-preview" role="status">
                    {amount
                        ? t('review.resolutions.convert.preview', {
                              target,
                              price: formatINRAmount((Number(amount) / standard).toFixed(2)),
                              amount: formatINRAmount(amount),
                          })
                        : t('review.resolutions.convert.previewNoPrice', { target })}
                </p>
            )}
        </div>
    );
}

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
    onConfirm: (productId: number | null, note: string | null, convertTo?: ConvertTo) => void;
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
                                key={`${request?.id}-${target.lineNumber}-${target.issue}-${target.action}`}
                                requestId={request?.reference}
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
    requestId,
    target,
    item,
    check,
    productImageUrl,
    isPending,
    error,
    onClose,
    onConfirm,
}: {
    requestId: string | undefined;
    target: ResolveTarget;
    item: POItem | undefined;
    check: LineCheck | undefined;
    productImageUrl: string | undefined;
    isPending: boolean;
    error: string | null;
    onClose: () => void;
    onConfirm: (productId: number | null, note: string | null, convertTo?: ConvertTo) => void;
}) {
    const { t } = useTranslation(commonNamespace);
    const noteId = useId();
    const [note, setNote] = useState('');
    const [productId, setProductId] = useState<number | null>(null);
    const suggestions = useMutation({
        mutationFn: () => suggestLineProducts(requestId!, target.lineNumber),
        retry: false,
    });
    // A decision that goes beyond our data (keep, convert by reading the PO, remove) records a reason.
    const asksNote = ['KEEP_AS_ORDERED', 'CONVERT_TO_OUR_UNIT', 'REMOVE_LINE'].includes(target.action);
    const converting = target.action === 'CONVERT_TO_OUR_UNIT';
    const [convertTo, setConvertTo] = useState<ConvertTo>({ unit: check?.productUom ?? '', quantity: '' });
    const mapping = target.action === 'MAP_PRODUCT';
    const actionKey = resolutionActionKey[target.action];
    const unit = check?.productUom ? conversionUnitLabel(t, check.productUom, 2) : '—';
    const change = lineChange(t, target, item, check);
    return (
        <>
            <Modal.Body className="po-review-decision-body">
                {/* The line as the PO states it, so the reviewer knows what the action applies to. */}
                <div className={`po-resolve-subject${mapping ? ' is-mapping' : ''}`}>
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
                    {mapping && (
                        <Tooltip delay={250}>
                            <Button
                                size="sm"
                                variant="secondary"
                                isDisabled={isPending || !requestId || suggestions.isPending}
                                onPress={() => suggestions.mutate()}
                            >
                                {suggestions.isPending ? (
                                    <Spinner size="sm" aria-hidden="true" />
                                ) : (
                                    <Sparkles size={16} aria-hidden="true" />
                                )}
                                {t(
                                    suggestions.isPending
                                        ? 'review.resolutions.autoDetect.finding'
                                        : 'review.resolutions.autoDetect.button',
                                )}
                            </Button>
                            <Tooltip.Content>{t('review.resolutions.autoDetect.tooltip')}</Tooltip.Content>
                        </Tooltip>
                    )}
                </div>
                {change && <p className="po-resolve-change">{change}</p>}
                {mapping && (
                    <ProductPicker
                        selected={productId}
                        onSelect={setProductId}
                        isDisabled={isPending}
                        suggestions={suggestions}
                    />
                )}
                {converting && check?.productId != null && (
                    <ConvertToOurUnit
                        productId={check.productId}
                        item={item}
                        value={convertTo}
                        onChange={setConvertTo}
                        isDisabled={isPending}
                    />
                )}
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
                    isDisabled={
                        isPending ||
                        (mapping && productId === null) ||
                        (converting && !(Number(convertTo.quantity) > 0))
                    }
                    isPending={isPending}
                    onPress={() =>
                        onConfirm(
                            mapping ? productId : null,
                            asksNote ? note.trim() || null : null,
                            converting ? { unit: convertTo.unit, quantity: convertTo.quantity.trim() } : undefined,
                        )
                    }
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
    suggestions,
}: {
    selected: number | null;
    onSelect: (id: number) => void;
    isDisabled: boolean;
    suggestions: {
        data?: Awaited<ReturnType<typeof suggestLineProducts>>;
        isPending: boolean;
        isError: boolean;
        error: Error | null;
    };
}) {
    const { t } = useTranslation(commonNamespace);
    const [search, setSearch] = useState('');
    const products = useProductsList({ page: 1, search: search.trim() });
    const items = products.data?.items ?? [];
    const suggestedIds = new Set(
        !suggestions.isPending && !suggestions.isError
            ? suggestions.data?.suggestions.map((product) => product.id)
            : [],
    );
    return (
        <fieldset className="po-resolve-products" disabled={isDisabled}>
            <legend className="label--required">{t('review.resolutions.pickProduct')}</legend>
            {suggestions.isPending && (
                <p className="po-resolve-empty" role="status">
                    {t('review.resolutions.autoDetect.loading')}
                </p>
            )}
            {suggestions.isError && (
                <p className="po-review-decision-error" role="alert">
                    {suggestions.error instanceof ApiError && suggestions.error.detail
                        ? suggestions.error.detail
                        : t('review.resolutions.autoDetect.failed')}
                </p>
            )}
            {!suggestions.isPending && !suggestions.isError && suggestions.data && (
                <section className="po-product-suggestions" aria-label={t('review.resolutions.autoDetect.results')}>
                    <p role="status">
                        {t(
                            suggestions.data.suggestions.length
                                ? 'review.resolutions.autoDetect.review'
                                : 'review.resolutions.autoDetect.empty',
                        )}
                    </p>
                    <ul>
                        {suggestions.data.suggestions.map((product, index) => (
                            <li key={product.id}>
                                <label>
                                    <input
                                        type="radio"
                                        name="resolve-product"
                                        checked={selected === product.id}
                                        onChange={() => onSelect(product.id)}
                                    />
                                    <ProductImage size="sm" url={product.imageUrl ?? undefined} />
                                    <span className="po-resolve-option-text">
                                        <strong>
                                            {index + 1}. {product.name}
                                        </strong>
                                        <small>{product.sku}</small>
                                        <span className="po-product-match-reason">{product.reason}</span>
                                    </span>
                                </label>
                            </li>
                        ))}
                    </ul>
                </section>
            )}
            {suggestedIds.size > 0 && (
                <p className="po-resolve-search-divider">{t('review.resolutions.autoDetect.manualSearch')}</p>
            )}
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
                    {items
                        .filter((product) => !suggestedIds.has(product.id))
                        .map((product) => (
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
