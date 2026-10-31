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
import { LineCheckDetails, LineCheckFlags, type LineResolveHandler } from './line-check-flags';
import { isLineLocked } from './line-check-issues';
import { newReviewItem } from './review-draft';
import { ReviewField } from './review-field';
import type { WarningTarget } from './review-warnings';

type RequestItemsEditorProps = {
    items: POItem[];
    isReadOnly: boolean;
    displayValue: boolean;
    onChange: (items: POItem[]) => void;
    errors: Record<string, string>;
    warningTarget?: WarningTarget | null;
    /** Results for the saved lines, matched to draft lines by line number. */
    lineChecks?: LineCheck[];
    resolutions?: LineResolution[];
    /** Omitted when lines can no longer be resolved, e.g. after a decision. */
    onResolve?: LineResolveHandler;
    resolveDisabledReason?: string | null;
};

/** On flagged lines these change only through resolution actions, so every change is recorded. */
const LOCKED_WHEN_FLAGGED: ReadonlySet<EditableItemKey> = new Set(['productCode', 'quantity', 'unitPrice']);

type EditableItemKey = Exclude<keyof POItem, 'lineNumber'>;
type ItemLabelKey = `review.items.${keyof typeof commonMessages.review.items}`;
export const itemFieldConfig: {
    key: EditableItemKey;
    titleKey: ItemLabelKey;
    kind?: 'decimal' | 'money' | 'multiline';
    maxLength?: number;
    required?: boolean;
}[] = [
    { key: 'productCode', titleKey: 'review.items.productCode', maxLength: 100 },
    { key: 'description', titleKey: 'review.items.description', kind: 'multiline', maxLength: 10000, required: true },
    { key: 'hsnCode', titleKey: 'review.items.hsnCode', maxLength: 20 },
    { key: 'quantity', titleKey: 'review.items.quantity', kind: 'decimal', required: true },
    { key: 'uom', titleKey: 'review.items.uom', maxLength: 40 },
    { key: 'packSize', titleKey: 'review.items.packSize', maxLength: 100 },
    { key: 'unitPrice', titleKey: 'review.items.unitPrice', kind: 'money' },
    { key: 'taxRate', titleKey: 'review.items.taxRate', kind: 'decimal' },
    { key: 'lineAmount', titleKey: 'review.items.lineAmount', kind: 'money' },
];

/** Compact HeroUI table with an expandable, full-field editor beneath each item. */
export function RequestItemsEditor({
    items,
    isReadOnly,
    displayValue,
    onChange,
    errors,
    warningTarget,
    lineChecks = [],
    resolutions = [],
    onResolve,
    resolveDisabledReason,
}: RequestItemsEditorProps) {
    const { t } = useTranslation(commonNamespace);
    const detailsId = useId();
    const checksByLine = new Map(lineChecks.map((check) => [check.lineNumber, check]));
    const isFlagged = (lineNumber: number) => isLineLocked(checksByLine.get(lineNumber));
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
    function removeItem(index: number) {
        if (isReadOnly) return;
        // The backend identifies draft rows by lineNumber; preserve remaining numbers rather than changing identities.
        onChange(items.filter((_, itemIndex) => itemIndex !== index));
        setSelectedIndex((previous) =>
            previous === null ? null : previous === index ? null : previous > index ? previous - 1 : previous,
        );
    }

    return (
        <div className="po-review-items-wrapper" data-review-path="items" tabIndex={-1}>
            {!isReadOnly && (
                <div className="po-review-items-toolbar">
                    <Button size="sm" variant="secondary" onPress={addItem} isDisabled={items.length >= 500}>
                        <Plus size={14} aria-hidden="true" />
                        {t('review.items.add')}
                    </Button>
                </div>
            )}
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
                                        <Table.Cell colSpan={4}>
                                            {selected && currentIndex !== null && (
                                                <div
                                                    id={detailsId}
                                                    className="po-review-item-details"
                                                    role="region"
                                                    aria-label={t('review.items.editLine', {
                                                        number: selected.lineNumber,
                                                    })}
                                                >
                                                    {checksByLine.has(selected.lineNumber) && (
                                                        <LineCheckDetails
                                                            check={checksByLine.get(selected.lineNumber)!}
                                                            item={selected}
                                                            resolutions={resolutions.filter(
                                                                (resolution) =>
                                                                    resolution.lineNumber === selected.lineNumber,
                                                            )}
                                                            onResolve={onResolve}
                                                            resolveDisabledReason={resolveDisabledReason}
                                                        />
                                                    )}
                                                    {(
                                                        [
                                                            {
                                                                title: 'review.items.productGroup',
                                                                keys: ['description', 'productCode', 'hsnCode'],
                                                            },
                                                            {
                                                                title: 'review.items.quantityGroup',
                                                                keys: ['quantity', 'uom', 'packSize'],
                                                            },
                                                            {
                                                                title: 'review.items.pricingGroup',
                                                                keys: ['unitPrice', 'taxRate', 'lineAmount'],
                                                            },
                                                        ] as const
                                                    ).map((group) => (
                                                        <div
                                                            className="po-review-item-group po-review-fields-container"
                                                            key={group.title}
                                                        >
                                                            <div className="po-review-field-grid po-review-item-field-grid">
                                                                {group.keys.map((key) => {
                                                                    if (displayValue && key === 'uom') return null;
                                                                    const config = itemFieldConfig.find(
                                                                        (field) => field.key === key,
                                                                    )!;
                                                                    const path = `items[${currentIndex}].${key}`;
                                                                    return (
                                                                        <ReviewField
                                                                            key={path}
                                                                            label={t(config.titleKey)}
                                                                            path={path}
                                                                            value={
                                                                                displayValue && key === 'quantity'
                                                                                    ? selected.quantity === null &&
                                                                                      !selected.uom?.trim()
                                                                                        ? null
                                                                                        : formatRequestQuantity(
                                                                                              selected.quantity,
                                                                                              selected.uom,
                                                                                          )
                                                                                    : selected[key]
                                                                            }
                                                                            kind={config.kind}
                                                                            maximumFractionDigits={
                                                                                key === 'unitPrice' ? 4 : undefined
                                                                            }
                                                                            maxLength={config.maxLength}
                                                                            required={config.required}
                                                                            isReadOnly={
                                                                                isReadOnly ||
                                                                                (LOCKED_WHEN_FLAGGED.has(key) &&
                                                                                    isFlagged(selected.lineNumber))
                                                                            }
                                                                            displayValue={displayValue}
                                                                            className={
                                                                                key === 'description'
                                                                                    ? 'po-review-field-wide'
                                                                                    : undefined
                                                                            }
                                                                            onChange={(value) =>
                                                                                updateField(key, value)
                                                                            }
                                                                            error={errors[path]}
                                                                        />
                                                                    );
                                                                })}
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </Table.Cell>
                                    </Table.Row>
                                ) : (
                                    <Table.Row
                                        id={id}
                                        textValue={item.description || t('review.items.unnamed')}
                                        className={index === currentIndex ? 'po-review-item-selected' : undefined}
                                    >
                                        <Table.Cell>
                                            <div className="po-review-item-identity">
                                                <strong>{item.description || t('review.items.unnamed')}</strong>
                                                <span>
                                                    {item.productCode ||
                                                        t('review.items.line', { number: item.lineNumber })}
                                                </span>
                                            </div>
                                            <LineCheckFlags check={checksByLine.get(item.lineNumber)} />
                                        </Table.Cell>
                                        <Table.Cell>
                                            {displayValue
                                                ? formatRequestQuantity(item.quantity, item.uom)
                                                : (item.quantity ?? '—')}
                                        </Table.Cell>
                                        <Table.Cell>{formatRequestAmount(item.lineAmount)}</Table.Cell>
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
                                                    onPress={() =>
                                                        setSelectedIndex((current) =>
                                                            current === index ? null : index,
                                                        )
                                                    }
                                                >
                                                    {index === currentIndex ? (
                                                        <ChevronDown size={15} aria-hidden="true" />
                                                    ) : (
                                                        <ChevronRight size={15} aria-hidden="true" />
                                                    )}
                                                </Button>
                                                {!isReadOnly && !isFlagged(item.lineNumber) && (
                                                    <Button
                                                        isIconOnly
                                                        size="sm"
                                                        variant="tertiary"
                                                        aria-label={t('review.items.removeLine', {
                                                            number: item.lineNumber,
                                                        })}
                                                        onPress={() => removeItem(index)}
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
            </Table>
        </div>
    );
}
