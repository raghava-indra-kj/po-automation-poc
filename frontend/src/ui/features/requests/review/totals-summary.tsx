import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { Money } from '@/ui/components/money';
import { absoluteAmountDifference, type CalculatedTotals } from './amounts';

/** Read-only totals and a comparison with the amount printed on the PO. */
export function TotalsSummary({
    totals,
    printedGrandTotal,
}: {
    totals: CalculatedTotals;
    printedGrandTotal?: string | null;
}) {
    const { t } = useTranslation(commonNamespace);
    const rows = [
        { key: 'subtotal', label: t('review.fields.subtotal'), value: totals?.subtotal },
        { key: 'taxAmount', label: t('review.fields.taxAmount'), value: totals?.taxAmount },
    ] as const;
    const difference =
        totals && printedGrandTotal != null ? absoluteAmountDifference(printedGrandTotal, totals.grandTotal) : null;
    const printedDiffers = difference !== null && Number(difference) > 0.05;
    return (
        <div className="po-review-totals-summary" aria-label={t('review.totals.title')}>
            <dl className="po-review-totals-values">
                {rows.map((row) => (
                    <div
                        key={row.key}
                        className="po-review-totals-row"
                        data-review-path={`totals.${row.key}`}
                        tabIndex={-1}
                    >
                        <dt>{row.label}</dt>
                        <dd>{row.value != null ? <Money value={row.value} /> : t('review.totals.incomplete')}</dd>
                    </div>
                ))}
                <div className="po-review-totals-row is-grand" data-review-path="totals.grandTotal" tabIndex={-1}>
                    <dt>{t('review.totals.calculatedTotal')}</dt>
                    <dd>{totals ? <Money value={totals.grandTotal} /> : t('review.totals.incomplete')}</dd>
                </div>
            </dl>
            {printedDiffers && (
                <div className="po-review-totals-comparison" role="status">
                    <p className="po-review-totals-warning">
                        <TriangleAlert size={15} aria-hidden="true" />
                        {t('review.totals.mismatch')}
                    </p>
                    <dl className="po-review-totals-values">
                        <div className="po-review-totals-row">
                            <dt>{t('review.totals.poTotal')}</dt>
                            <dd>
                                <Money value={printedGrandTotal ?? null} />
                            </dd>
                        </div>
                        <div className="po-review-totals-row">
                            <dt>{t('review.totals.difference')}</dt>
                            <dd>
                                <Money value={difference} />
                            </dd>
                        </div>
                    </dl>
                </div>
            )}
            {totals === null && <p className="po-review-totals-note">{t('review.totals.incompleteHint')}</p>}
        </div>
    );
}
