import { Button, Table } from '@heroui/react';
import { Eye, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { POItem } from '@/infra/api/po-automation/contracts/common';
import type commonMessages from '../../../../../public/locales/en/common.json';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { formatRequestAmount } from '../requests-format';
import { newReviewItem } from './review-draft';
import { ReviewField } from './review-field';

type RequestItemsEditorProps = {
    items: POItem[];
    currency: string | null;
    isReadOnly: boolean;
    onChange: (items: POItem[]) => void;
    warningFor: (path: string) => string | undefined;
    errors: Record<string, string>;
};

type EditableItemKey = Exclude<keyof POItem, 'lineNumber'>;
type ItemLabelKey = `review.items.${keyof typeof commonMessages.review.items}`;
const itemFieldConfig: {
    key: EditableItemKey;
    titleKey: ItemLabelKey;
    kind?: 'decimal' | 'multiline';
    maxLength?: number;
    required?: boolean;
}[] = [
    { key: 'productCode', titleKey: 'review.items.productCode', maxLength: 100 },
    { key: 'description', titleKey: 'review.items.description', kind: 'multiline', maxLength: 10000, required: true },
    { key: 'hsnCode', titleKey: 'review.items.hsnCode', maxLength: 20 },
    { key: 'quantity', titleKey: 'review.items.quantity', kind: 'decimal', required: true },
    { key: 'uom', titleKey: 'review.items.uom', maxLength: 40 },
    { key: 'packSize', titleKey: 'review.items.packSize', maxLength: 100 },
    { key: 'unitPrice', titleKey: 'review.items.unitPrice', kind: 'decimal' },
    { key: 'taxRate', titleKey: 'review.items.taxRate', kind: 'decimal' },
    { key: 'lineAmount', titleKey: 'review.items.lineAmount', kind: 'decimal' },
];

/** Compact HeroUI table plus an inline, full-field editor for the selected item. */
export function RequestItemsEditor({
    items,
    currency,
    isReadOnly,
    onChange,
    warningFor,
    errors,
}: RequestItemsEditorProps) {
    const { t } = useTranslation(commonNamespace);
    const [selectedIndex, setSelectedIndex] = useState<number | null>(items.length > 0 ? 0 : null);
    useEffect(() => {
        if (selectedIndex !== null && selectedIndex >= items.length)
            setSelectedIndex(items.length ? items.length - 1 : null);
    }, [items.length, selectedIndex]);
    useEffect(() => {
        const failingItem = Object.keys(errors).find((key) => /^items\[\d+\]\./.test(key));
        const index = failingItem ? Number(failingItem.match(/\d+/)?.[0]) : -1;
        if (index >= 0 && index < items.length) setSelectedIndex(index);
    }, [errors, items.length]);
    const currentIndex = selectedIndex !== null && selectedIndex < items.length ? selectedIndex : null;
    const selected = currentIndex !== null ? items[currentIndex] : null;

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
        <div className="po-review-items-wrapper">
            <div className="po-review-items-toolbar">
                <span className="po-review-item-count">{t('review.items.count', { count: items.length })}</span>
                {!isReadOnly && (
                    <Button size="sm" variant="secondary" onPress={addItem} isDisabled={items.length >= 500}>
                        <Plus size={14} aria-hidden="true" />
                        {t('review.items.add')}
                    </Button>
                )}
            </div>
            {warningFor('items') && (
                <p className="po-review-item-warning" role="status">
                    {warningFor('items')}
                </p>
            )}
            {errors.items && (
                <p className="po-review-item-warning" role="alert">
                    {errors.items}
                </p>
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
                            items={items}
                            renderEmptyState={() => (
                                <div className="po-review-items-empty">{t('review.items.noItems')}</div>
                            )}
                        >
                            {(item) => {
                                const index = items.indexOf(item);
                                return (
                                    <Table.Row
                                        id={item.lineNumber}
                                        className={index === currentIndex ? 'po-review-item-selected' : undefined}
                                    >
                                        <Table.Cell>
                                            <div className="po-review-item-identity">
                                                <strong>{item.description || t('review.items.unnamed')}</strong>
                                                <span>
                                                    {item.productCode ||
                                                        t('review.items.line', { number: item.lineNumber })}
                                                </span>
                                                {(errors[`items[${index}].description`] ||
                                                    errors[`items[${index}].quantity`]) && (
                                                    <span className="po-review-item-error">
                                                        {t('review.decision.validation.checkLine')}
                                                    </span>
                                                )}
                                            </div>
                                        </Table.Cell>
                                        <Table.Cell>{item.quantity ?? '—'}</Table.Cell>
                                        <Table.Cell>{formatRequestAmount(item.lineAmount, currency)}</Table.Cell>
                                        <Table.Cell>
                                            <div className="po-review-item-actions">
                                                <Button
                                                    isIconOnly
                                                    size="sm"
                                                    variant="tertiary"
                                                    aria-label={t(
                                                        isReadOnly
                                                            ? 'review.items.viewLine'
                                                            : 'review.items.inspectLine',
                                                        { number: item.lineNumber },
                                                    )}
                                                    onPress={() => setSelectedIndex(index)}
                                                >
                                                    {isReadOnly ? (
                                                        <Eye size={15} aria-hidden="true" />
                                                    ) : (
                                                        <Pencil size={15} aria-hidden="true" />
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
                                                        onPress={() => removeItem(index)}
                                                    >
                                                        <Trash2 size={15} aria-hidden="true" />
                                                    </Button>
                                                )}
                                            </div>
                                        </Table.Cell>
                                    </Table.Row>
                                );
                            }}
                        </Table.Body>
                    </Table.Content>
                </Table.ScrollContainer>
            </Table>
            {selected && currentIndex !== null && (
                <div
                    className="po-review-item-details"
                    aria-label={t('review.items.editLine', { number: selected.lineNumber })}
                >
                    <h4>{t('review.items.line', { number: selected.lineNumber })}</h4>
                    <div className="po-review-field-grid po-review-item-field-grid">
                        {itemFieldConfig.map(({ key, titleKey, kind, maxLength, required }) => {
                            const path = `items[${currentIndex}].${key}`;
                            return (
                                <ReviewField
                                    key={path}
                                    label={t(titleKey)}
                                    path={path}
                                    value={selected[key]}
                                    kind={kind}
                                    maxLength={maxLength}
                                    required={required}
                                    isReadOnly={isReadOnly}
                                    className={key === 'description' ? 'po-review-field-wide' : undefined}
                                    onChange={(value) => updateField(key, value)}
                                    warning={warningFor(path)}
                                    error={errors[path]}
                                />
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
}
