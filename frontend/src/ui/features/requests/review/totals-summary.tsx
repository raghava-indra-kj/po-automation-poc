import { Tooltip } from '@heroui/react';
import { Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatINRAmount } from '@/core/formatting/currency';
import { commonNamespace } from '@/infra/i18n/namespaces';
import type { CalculatedTotals } from './amounts';

/** Read-only totals, calculated from the lines; nothing here is typed in. */
export function TotalsSummary({
    totals,
    printedGrandTotal,
}: {
    totals: CalculatedTotals;
    /** The grand total printed on the PO, shown only when it differs from the calculated one. */
    printedGrandTotal?: string | null;
}) {
    const { t } = useTranslation(commonNamespace);
    const rows = [
        {
            key: 'subtotal',
            label: t('review.fields.subtotal'),
            value: totals?.subtotal,
            help: t('review.totals.subtotalHelp'),
        },
        {
            key: 'taxAmount',
            label: t('review.fields.taxAmount'),
            value: totals?.taxAmount,
            help: t('review.totals.taxHelp'),
        },
    ] as const;
    const printedDiffers =
        printedGrandTotal != null &&
        totals !== null &&
        Math.abs(Number(printedGrandTotal) - Number(totals.grandTotal)) > 0.05;
    return (
        <dl className="po-review-totals-summary" aria-label={t('review.totals.title')}>
            {rows.map((row) => (
                <div
                    key={row.key}
                    className="po-review-totals-row"
                    data-review-path={`totals.${row.key}`}
                    tabIndex={-1}
                >
                    <dt>
                        {row.label}
                        <TotalsHelp label={row.label} text={row.help} />
                    </dt>
                    <dd>{row.value != null ? formatINRAmount(row.value) : t('review.totals.incomplete')}</dd>
                </div>
            ))}
            <div className="po-review-totals-row is-grand" data-review-path="totals.grandTotal" tabIndex={-1}>
                <dt>
                    {t('review.fields.grandTotal')}
                    <TotalsHelp label={t('review.fields.grandTotal')} text={t('review.totals.grandHelp')} />
                </dt>
                <dd>
                    {totals ? formatINRAmount(totals.grandTotal) : t('review.totals.incomplete')}
                    {printedDiffers && (
                        <small className="po-review-totals-printed">
                            {t('review.totals.printed', { amount: formatINRAmount(printedGrandTotal) })}
                        </small>
                    )}
                </dd>
            </div>
            {totals === null && <p className="po-review-totals-note">{t('review.totals.incompleteHint')}</p>}
        </dl>
    );
}

function TotalsHelp({ label, text }: { label: string; text: string }) {
    const { t } = useTranslation(commonNamespace);
    return (
        <Tooltip delay={200}>
            <Tooltip.Trigger>
                <button
                    type="button"
                    className="po-review-field-help"
                    aria-label={t('review.help.label', { field: label })}
                >
                    <Info size={13} aria-hidden="true" />
                </button>
            </Tooltip.Trigger>
            <Tooltip.Content>{text}</Tooltip.Content>
        </Tooltip>
    );
}
