import { Button, Table } from '@heroui/react';
import { ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { POItem } from '@/infra/api/po-automation/contracts/common';
import type { LineCheck } from '@/infra/api/po-automation/contracts/line-checks';
import type { LineResolution } from '@/infra/api/po-automation/contracts/resolutions';
import type commonMessages from '../../../../../public/locales/en/common.json';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { formatRequestAmount, formatRequestQuantity } from '../requests-format';
import { LineCheckDetails, LineCheckFlags, LineStatusIcon, type LineResolveHandler } from './line-check-flags';
import { isLineLocked } from './line-check-issues';
import { ProductImage } from '../../products/components/product-image';
import { calculateLineAmount } from './amounts';
import { newReviewItem } from './review-draft';
import { ReviewField } from './review-field';
import type { WarningTarget } from './review-warnings';

type RequestItemsEditorProps = {
    items: POItem[];
    isReadOnly: boolean;
    displayValue: boolean;
    onChange: (items: POItem[]) => void;
    errors: Record<string, string>;
    responsiveTiles?: boolean;
    warningTarget?: WarningTarget | null;
    /** Results for the saved lines, matched to draft lines by line number. */
    lineChecks?: LineCheck[];
    resolutions?: LineResolution[];
    /** Product image address by line number; lines without one show a placeholder. */
    productImages?: Record<string, string>;
    /** Omitted when lines can no longer be resolved, e.g. after a decision. */
    onResolve?: LineResolveHandler;
    onCreateProduct?: (lineNumber: number, issue: 'MISSING_CODE' | 'NOT_SUPPLIED') => void;
    resolveDisabledReason?: string | null;
    conversionError?: { lineNumber: number; message: string };
};

/** On flagged lines these change only through resolution actions, so every change is recorded. */
const LOCKED_WHEN_FLAGGED: ReadonlySet<EditableItemKey> = new Set(['productCode', 'quantity', 'unitPrice', 'taxRate']);

type EditableItemKey = Exclude<keyof POItem, 'lineNumber'>;
type ItemLabelKey = `review.items.${keyof typeof commonMessages.review.items}`;
export const itemFieldConfig: {
    key: EditableItemKey;
    titleKey: ItemLabelKey;
    kind?: 'decimal' | 'money' | 'multiline';
    maxLength?: number;
    required?: boolean;
    calculated?: boolean;
}[] = [
    { key: 'sourceLineNumber', titleKey: 'review.items.sourceLineNumber', maxLength: 100 },
    { key: 'description', titleKey: 'review.items.description', maxLength: 10000, required: true },
    { key: 'notes', titleKey: 'review.items.notes', kind: 'multiline', maxLength: 10000 },
    { key: 'productCode', titleKey: 'review.items.productCode', maxLength: 100, required: true },
    { key: 'hsnCode', titleKey: 'review.items.hsnCode', maxLength: 20 },
    { key: 'quantity', titleKey: 'review.items.quantity', kind: 'decimal', required: true },
    { key: 'uom', titleKey: 'review.items.uom', maxLength: 40, required: true },
    { key: 'unitPrice', titleKey: 'review.items.unitPrice', kind: 'money', required: true },
    { key: 'taxRate', titleKey: 'review.items.taxRate', kind: 'decimal', required: true },
    // Calculated from quantity and unit price; shown, never typed in.
    { key: 'lineAmount', titleKey: 'review.items.lineAmount', kind: 'money', calculated: true },
];

/** Compact HeroUI table with an expandable, full-field editor beneath each item. */
export function RequestItemsEditor({
    items,
    isReadOnly,
    displayValue,
    onChange,
    errors,
    responsiveTiles = false,
    warningTarget,
    lineChecks = [],
    resolutions = [],
    productImages = {},
    onResolve,
    onCreateProduct,
    resolveDisabledReason,
    conversionError,
}: RequestItemsEditorProps) {
    const { t } = useTranslation(commonNamespace);
    const detailsId = useId();
    const checksByLine = new Map(lineChecks.map((check) => [check.lineNumber, check]));
    const isFlagged = (lineNumber: number) => isLineLocked(checksByLine.get(lineNumber));
    // A line with an open or kept issue is removed through the recorded Remove line action (with its note).
    const hasIssues = (lineNumber: number) => (checksByLine.get(lineNumber)?.issues.length ?? 0) > 0;
    function remove(lineNumber: number, index: number) {
        const issue = checksByLine.get(lineNumber)?.issues[0];
        if (issue) onResolve?.(lineNumber, issue, 'REMOVE_LINE');
        else removeItem(index);
    }
    const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
    useEffect(() => {
        const match = warningTarget && /^items\[(\d+)\]\./.exec(warningTarget.path);
        if (match && Number(match[1]) < items.length) setSelectedIndex(Number(match[1]));
    }, [warningTarget, items.length]);
    useEffect(() => {
        if (selectedIndex !== null && selectedIndex >= items.length)
            setSelectedIndex(items.length ? items.length - 1 : null);
    }, [items.length, selectedIndex]);
    const currentIndex = selectedIndex !== null && selectedIndex < items.length ? selectedIndex : null;
    const selected = currentIndex !== null ? items[currentIndex] : null;
    const entries = items.flatMap((item, index) => [
        { id: String(item.lineNumber), item, index, detail: false },
        ...(index === currentIndex ? [{ id: `${item.lineNumber}-details`, item, index, detail: true }] : []),
    ]);

    function updateField<K extends EditableItemKey>(key: K, value: POItem[K]) {
        if (currentIndex === null || isReadOnly) return;
        onChange(items.map((item, index) => (index === currentIndex ? { ...item, [key]: value } : item)));
    }
    function addItem() {
        if (isReadOnly || items.length >= 500) return;
        onChange([...items, newReviewItem(items)]);
        setSelectedIndex(items.length);
    }
    function toggleDetails(index: number) {
        setSelectedIndex((current) => (current === index ? null : index));
    }
    function removeItem(index: number) {
        if (isReadOnly) return;
        // The backend identifies draft rows by lineNumber; preserve remaining numbers rather than changing identities.
        onChange(items.filter((_, itemIndex) => itemIndex !== index));
        setSelectedIndex((previous) =>
            previous === null ? null : previous === index ? null : previous > index ? previous - 1 : previous,
        );
    }

    function renderDetails(id: string) {
        if (!selected || currentIndex === null) return null;
        return (
            <div
                id={id}
                className="po-review-item-details"
                role="region"
                aria-label={t('review.items.editLine', { number: selected.lineNumber })}
            >
                {checksByLine.has(selected.lineNumber) && (
                    <LineCheckDetails
                        check={checksByLine.get(selected.lineNumber)!}
                        item={selected}
                        resolutions={resolutions.filter((resolution) => resolution.lineNumber === selected.lineNumber)}
                        onResolve={onResolve}
                        onCreateProduct={onCreateProduct}
                        resolveDisabledReason={resolveDisabledReason}
                        conversionError={
                            conversionError?.lineNumber === selected.lineNumber ? conversionError.message : undefined
                        }
                    />
                )}
                <div className="po-review-item-field-grid">
                    {itemFieldConfig.map((config) => {
                        const { key } = config;
                        if (displayValue && key === 'uom') return null;
                        const path = 'items[' + currentIndex + '].' + key;
                        const value = config.calculated
                            ? calculateLineAmount(selected.quantity, selected.unitPrice)
                            : displayValue && key === 'quantity' && (selected.quantity !== null || selected.uom?.trim())
                              ? formatRequestQuantity(selected.quantity, selected.uom)
                              : (selected[key] ?? null);
                        return (
                            <ReviewField
                                key={path}
                                label={t(config.titleKey)}
                                path={path}
                                value={value}
                                kind={config.kind}
                                maximumFractionDigits={key === 'unitPrice' ? 4 : undefined}
                                maxLength={config.maxLength}
                                required={config.required}
                                isReadOnly={
                                    isReadOnly || (LOCKED_WHEN_FLAGGED.has(key) && isFlagged(selected.lineNumber))
                                }
                                displayValue={displayValue || config.calculated}
                                className={
                                    key === 'description' || key === 'notes' ? 'po-review-field-wide' : undefined
                                }
                                onChange={(next) => updateField(key, next)}
                                error={errors[path]}
                            />
                        );
                    })}
                </div>
            </div>
        );
    }

    return (
        <div
            className="po-review-items-wrapper"
            data-responsive-tiles={responsiveTiles || undefined}
            data-review-path="items"
            tabIndex={-1}
        >
            <Table className="po-review-items-table">
                <Table.ScrollContainer className="po-review-items-table-scroll">
                    <Table.Content aria-label={t('review.items.tableLabel')}>
                        <Table.Header>
                            <Table.Column id="item" isRowHeader>
                                {t('review.items.product')}
                            </Table.Column>
                            <Table.Column id="quantity">{t('review.items.quantity')}</Table.Column>
                            <Table.Column id="amount">{t('review.items.lineAmount')}</Table.Column>
                            <Table.Column id="actions">{t('review.items.actions')}</Table.Column>
                        </Table.Header>
                        <Table.Body
                            items={entries}
                            renderEmptyState={() => (
                                <div className="po-review-items-empty">{t('review.items.noItems')}</div>
                            )}
                        >
                            {({ id, item, index, detail }) =>
                                detail ? (
                                    <Table.Row
                                        id={id}
                                        textValue={t('review.items.editLine', { number: item.lineNumber })}
                                        className="po-review-item-detail-row"
                                    >
                                        <Table.Cell colSpan={4}>{renderDetails(detailsId)}</Table.Cell>
                                    </Table.Row>
                                ) : (
                                    <Table.Row
                                        id={id}
                                        textValue={item.description || t('review.items.unnamed')}
                                        onAction={() => toggleDetails(index)}
                                        className={index === currentIndex ? 'po-review-item-selected' : undefined}
                                    >
                                        <Table.Cell>
                                            <div className="po-review-item-product">
                                                <ProductImage size="sm" url={productImages[item.lineNumber]} />
                                                <div className="po-review-item-identity">
                                                    <span className="po-review-item-name">
                                                        <strong>{item.description || t('review.items.unnamed')}</strong>
                                                        <LineStatusIcon check={checksByLine.get(item.lineNumber)} />
                                                    </span>
                                                    <span>
                                                        {item.sourceLineNumber &&
                                                            t('review.items.sourceLineLabel', {
                                                                number: item.sourceLineNumber,
                                                            }) + ' · '}
                                                        {item.productCode ||
                                                            t('review.items.line', { number: item.lineNumber })}
                                                    </span>
                                                </div>
                                            </div>
                                            <LineCheckFlags check={checksByLine.get(item.lineNumber)} />
                                        </Table.Cell>
                                        <Table.Cell className="po-review-item-quantity">
                                            {formatRequestQuantity(item.quantity, item.uom)}
                                        </Table.Cell>
                                        <Table.Cell>
                                            {formatRequestAmount(calculateLineAmount(item.quantity, item.unitPrice))}
                                        </Table.Cell>
                                        <Table.Cell>
                                            <div className="po-review-item-actions">
                                                <Button
                                                    isIconOnly
                                                    size="sm"
                                                    variant="tertiary"
                                                    aria-label={t(
                                                        index === currentIndex
                                                            ? 'review.items.hideLine'
                                                            : 'review.items.expandLine',
                                                        { number: item.lineNumber },
                                                    )}
                                                    aria-expanded={index === currentIndex}
                                                    aria-controls={index === currentIndex ? detailsId : undefined}
                                                    onPress={() => toggleDetails(index)}
                                                >
                                                    {index === currentIndex ? (
                                                        <ChevronDown size={15} aria-hidden="true" />
                                                    ) : (
                                                        <ChevronRight size={15} aria-hidden="true" />
                                                    )}
                                                </Button>
                                                {!isReadOnly && (
                                                    <Button
                                                        isIconOnly
                                                        size="sm"
                                                        variant="tertiary"
                                                        aria-label={t('review.items.removeLine', {
                                                            number: item.lineNumber,
                                                        })}
                                                        isDisabled={
                                                            hasIssues(item.lineNumber) &&
                                                            (!onResolve || Boolean(resolveDisabledReason))
                                                        }
                                                        onPress={() => remove(item.lineNumber, index)}
                                                    >
                                                        <Trash2 size={15} aria-hidden="true" />
                                                    </Button>
                                                )}
                                            </div>
                                        </Table.Cell>
                                    </Table.Row>
                                )
                            }
                        </Table.Body>
                    </Table.Content>
                </Table.ScrollContainer>
                {!isReadOnly && (
                    <Table.Footer className="po-review-items-footer">
                        <Button size="sm" variant="ghost" onPress={addItem} isDisabled={items.length >= 500}>
                            <Plus size={14} aria-hidden="true" />
                            {t('review.items.add')}
                        </Button>
                    </Table.Footer>
                )}
            </Table>
            {responsiveTiles && (
                <div className="po-review-item-tiles">
                    {items.length ? (
                        <ul aria-label={t('review.items.tableLabel')}>
                            {items.map((item, index) => {
                                const expanded = currentIndex === index;
                                const tileDetailsId = detailsId + '-tile';
                                const summaryId = detailsId + '-tile-summary-' + item.lineNumber;
                                return (
                                    <li key={item.lineNumber}>
                                        <button
                                            type="button"
                                            className="po-review-item-tile"
                                            aria-label={t(
                                                expanded ? 'review.items.hideLine' : 'review.items.expandLine',
                                                { number: item.lineNumber },
                                            )}
                                            aria-describedby={summaryId}
                                            aria-expanded={expanded}
                                            aria-controls={expanded ? tileDetailsId : undefined}
                                            onClick={() => toggleDetails(index)}
                                        >
                                            <ProductImage size="sm" url={productImages[item.lineNumber]} />
                                            <span id={summaryId} className="po-review-item-tile-copy">
                                                <strong>{item.description || t('review.items.unnamed')}</strong>
                                                <span className="po-review-item-tile-meta">
                                                    <span>
                                                        {item.sourceLineNumber &&
                                                            t('review.items.sourceLineLabel', {
                                                                number: item.sourceLineNumber,
                                                            }) + ' · '}
                                                        {item.productCode ||
                                                            t('review.items.line', { number: item.lineNumber })}
                                                    </span>
                                                    <span>
                                                        <span aria-hidden="true">· </span>
                                                        {formatRequestQuantity(item.quantity, item.uom)}
                                                    </span>
                                                </span>
                                            </span>
                                            <span className="po-review-item-tile-chevron" aria-hidden="true">
                                                {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                                            </span>
                                        </button>
                                        {expanded && renderDetails(tileDetailsId)}
                                    </li>
                                );
                            })}
                        </ul>
                    ) : (
                        <div className="po-review-items-empty">{t('review.items.noItems')}</div>
                    )}
                </div>
            )}
        </div>
    );
}
