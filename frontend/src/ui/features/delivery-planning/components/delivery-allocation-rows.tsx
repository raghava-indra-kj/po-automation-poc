import { Input } from '@heroui/react';
import { useTranslation } from 'react-i18next';
import type { AcceptedPlanningLine } from '@/infra/api/po-automation/contracts/delivery-plans';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { ProductImage } from '../../products/components/product-image';
import {
    lineTotals,
    packingBasis,
    quantityText,
    quantityUnits,
    type PlanDraft,
    type PlanIssues,
} from '../delivery-plan-draft';

type Props = {
    lines: AcceptedPlanningLine[];
    draft: PlanDraft;
    deliveryIndex: number;
    issues: PlanIssues;
    readOnly: boolean;
    busy: boolean;
    onQuantityChange: (lineId: number, value: string) => void;
};

export function DeliveryAllocationRows({
    lines,
    draft,
    deliveryIndex,
    issues,
    readOnly,
    busy,
    onQuantityChange,
}: Props) {
    const { t } = useTranslation(commonNamespace);
    const delivery = draft.deliveries[deliveryIndex];

    return (
        <ul className="po-delivery-allocation-rows" aria-label={t('deliveryPlanning.allocations')}>
            {lines.map((line) => {
                const { approved, allocated, remaining } = lineTotals(line, draft);
                const basis = packingBasis(line);
                const unit = basis?.unit ?? line.uom;
                const format = (quantity: bigint) => [quantityText(quantity), unit].filter(Boolean).join(' ');
                const value = delivery.quantities[line.id] ?? '';
                const quantity = quantityUnits(value);
                const fieldId = `delivery-allocation-${delivery.key}-${line.id}`;
                const issue = issues[`allocation-${delivery.key}-${line.id}`];
                const overallocated = remaining < 0n;
                const otherAllocations = draft.deliveries
                    .map((row, index) => ({ index, quantity: quantityUnits(row.quantities[line.id] ?? '') }))
                    .filter((row) => row.index !== deliveryIndex);
                const elsewhere = otherAllocations.filter((row) => (row.quantity ?? 0n) > 0n);
                const destination =
                    elsewhere.length === 1
                        ? t('deliveryPlanning.delivery', { number: elsewhere[0].index + 1 })
                        : t('deliveryPlanning.otherShipmentDestination');
                let status = '';
                if (overallocated) {
                    status = t('deliveryPlanning.overAccepted', { quantity: quantityText(-remaining) });
                } else if (quantity !== null && otherAllocations.every((row) => row.quantity !== null)) {
                    if (remaining > 0n) {
                        status = t('deliveryPlanning.leftToAssign', { quantity: quantityText(remaining) });
                        if (elsewhere.length) {
                            status += ` · ${t('deliveryPlanning.assignedElsewhere', {
                                quantity: quantityText(allocated - quantity),
                                destination,
                            })}`;
                        }
                    } else if (quantity === 0n && elsewhere.length) {
                        status = t('deliveryPlanning.allAssignedElsewhere', {
                            quantity: quantityText(approved),
                            destination,
                        });
                    }
                }
                const description = [issue && `${fieldId}-error`, status && `${fieldId}-status`]
                    .filter(Boolean)
                    .join(' ');
                return (
                    <li key={line.id} className="po-delivery-allocation-row">
                        <div className="po-delivery-product-cell">
                            <ProductImage size="sm" url={line.productImageUrl} />
                            <div className="po-delivery-product">
                                <strong>{line.description}</strong>
                                <div className="po-delivery-product-meta">
                                    {line.productCode && <span>{line.productCode}</span>}
                                    <span>
                                        {line.productCode && <span aria-hidden="true">· </span>}
                                        {t('deliveryPlanning.acceptedQuantity', { quantity: format(approved) })}
                                    </span>
                                    {basis && (
                                        <span>
                                            <span aria-hidden="true">· </span>
                                            {t('deliveryPlanning.packQuantity', { quantity: basis.size })}
                                        </span>
                                    )}
                                </div>
                                {issues[`packing-${line.id}`] && (
                                    <p className="po-delivery-field-error">{t('deliveryPlanning.missingPacking')}</p>
                                )}
                            </div>
                        </div>
                        <div className="po-delivery-allocation-values">
                            <div className="po-delivery-quantity-field">
                                {readOnly ? (
                                    <>
                                        <span>{t('deliveryPlanning.inShipment')}</span>
                                        <strong>{format(quantity ?? 0n)}</strong>
                                    </>
                                ) : (
                                    <>
                                        <label htmlFor={fieldId}>{t('deliveryPlanning.shipHere')}</label>
                                        <Input
                                            id={fieldId}
                                            aria-label={t('deliveryPlanning.allocationQuantity', {
                                                delivery: deliveryIndex + 1,
                                                product: line.description,
                                                line: line.lineNumber,
                                            })}
                                            aria-invalid={issue || overallocated ? true : undefined}
                                            aria-describedby={description || undefined}
                                            variant="secondary"
                                            inputMode="decimal"
                                            maxLength={19}
                                            value={value}
                                            placeholder={t('deliveryPlanning.quantityPlaceholder')}
                                            readOnly={busy}
                                            onChange={(event) => onQuantityChange(line.id, event.target.value)}
                                        />
                                    </>
                                )}
                            </div>
                            {status && (
                                <p
                                    id={`${fieldId}-status`}
                                    className={overallocated ? 'po-delivery-field-error' : 'po-delivery-field-hint'}
                                >
                                    {status}
                                </p>
                            )}
                            {issue && (
                                <p id={`${fieldId}-error`} className="po-delivery-field-error">
                                    {t(`deliveryPlanning.${issue.key}`, issue.values)}
                                </p>
                            )}
                        </div>
                    </li>
                );
            })}
        </ul>
    );
}
