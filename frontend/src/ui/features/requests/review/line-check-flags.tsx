import { Chip } from '@heroui/react';
import { AlertTriangle, CheckCircle2, CircleAlert, ShieldCheck } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { POItem } from '@/infra/api/po-automation/contracts/common';
import type { LineCheck } from '@/infra/api/po-automation/contracts/line-checks';
import { formatINRAmount } from '@/core/formatting/currency';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { formatRequestQuantity } from '../requests-format';
import { lineCheckIssues, lineIssueSeverity, summarizeLineChecks } from './line-check-issues';
import './line-checks.css';

/** Compact flags for an item row; nothing is shown when the line has not been checked yet. */
export function LineCheckFlags({ check }: { check: LineCheck | undefined }) {
    const { t } = useTranslation(commonNamespace);
    if (!check) return null;
    const issues = lineCheckIssues(check);
    if (issues.length === 0) {
        const passed = check.priceStatus === 'MATCH' && check.quantityStatus === 'FULL_SHIPPERS';
        return (
            <div className="po-line-check-flags">
                <Chip size="sm" variant="soft" color={passed ? 'success' : 'default'}>
                    {t(passed ? 'review.checks.flags.passed' : 'review.checks.flags.notChecked')}
                </Chip>
            </div>
        );
    }
    return (
        <div className="po-line-check-flags">
            {issues.map((issue) => (
                <Chip
                    key={issue}
                    size="sm"
                    variant="soft"
                    color={lineIssueSeverity[issue] === 'blocking' ? 'danger' : 'warning'}
                >
                    {t(`review.checks.flags.${issue}`)}
                </Chip>
            ))}
        </div>
    );
}

/** What the line was compared with, so a reviewer can see why it was flagged. */
export function LineCheckDetails({ check, item }: { check: LineCheck; item: POItem }) {
    const { t } = useTranslation(commonNamespace);
    const headingId = useId();
    const matched = check.productMatchStatus === 'MATCHED';
    const discount = check.discountPct === null ? null : `${Number(check.discountPct)}%`;

    let product: string;
    if (check.productMatchStatus === 'MISSING_CODE') product = t('review.checks.product.missingCode');
    else if (check.productMatchStatus === 'NOT_SUPPLIED')
        product = t('review.checks.product.notSupplied', { code: item.productCode ?? '' });
    else product = check.productName ?? t('review.checks.product.removed');

    let price: string | null = null;
    if (matched) {
        if (check.priceStatus === 'NOT_CHECKED' || check.expectedUnitPrice === null) {
            price = t('review.checks.price.notChecked');
        } else {
            const expected = t('review.checks.price.expected', {
                expected: formatINRAmount(check.expectedUnitPrice),
                list: formatINRAmount(check.listPrice, 4),
                discount,
            });
            const outcome =
                check.priceStatus === 'MATCH'
                    ? t('review.checks.price.match')
                    : check.priceStatus === 'MISSING_PO_PRICE'
                      ? t('review.checks.price.missing')
                      : t('review.checks.price.mismatch', { price: formatINRAmount(item.unitPrice, 4) });
            price = `${expected} ${outcome}`;
        }
    }

    let quantity: string | null = null;
    if (matched) {
        if (check.quantityStatus === 'NOT_CHECKED') quantity = t('review.checks.quantity.notChecked');
        else if (check.quantityStatus === 'FULL_SHIPPERS')
            quantity = t('review.checks.quantity.full', { size: check.shipperSize });
        else if (check.quantityStatus === 'BELOW_ONE_SHIPPER')
            quantity = t('review.checks.quantity.belowOne', { size: check.shipperSize });
        else
            quantity = t('review.checks.quantity.notFull', {
                size: check.shipperSize,
                suggested: formatRequestQuantity(check.suggestedQuantity, item.uom),
            });
    }

    return (
        <section className="po-line-check-details" aria-labelledby={headingId}>
            <h4 id={headingId}>
                <ShieldCheck size={15} aria-hidden="true" />
                {t('review.checks.title')}
            </h4>
            <dl>
                <div>
                    <dt>{t('review.checks.product.label')}</dt>
                    <dd>{product}</dd>
                </div>
                {price && (
                    <div>
                        <dt>{t('review.checks.price.label')}</dt>
                        <dd>{price}</dd>
                    </div>
                )}
                {quantity && (
                    <div>
                        <dt>{t('review.checks.quantity.label')}</dt>
                        <dd>{quantity}</dd>
                    </div>
                )}
            </dl>
        </section>
    );
}

/** Counts across all saved lines; unsaved edits are checked when they are saved. */
export function LineChecksSummary({ checks, isDirty }: { checks: LineCheck[]; isDirty: boolean }) {
    const { t } = useTranslation(commonNamespace);
    if (checks.length === 0) return null;
    const { blocking, warnings, linesWithIssues } = summarizeLineChecks(checks);
    const clear = blocking === 0 && warnings === 0;
    const Icon = blocking > 0 ? CircleAlert : warnings > 0 ? AlertTriangle : CheckCircle2;
    return (
        <div
            className={`po-line-checks-summary ${blocking > 0 ? 'is-blocking' : warnings > 0 ? 'is-warning' : 'is-clear'}`}
            role="status"
            aria-label={t('review.checks.title')}
        >
            <Icon size={16} aria-hidden="true" />
            <div className="po-line-checks-summary-copy">
                <strong>
                    {clear
                        ? t('review.checks.summary.clear', { count: checks.length })
                        : t('review.checks.summary.issues', { count: linesWithIssues })}
                </strong>
                {!clear && (
                    <span>
                        {[
                            blocking > 0 ? t('review.checks.summary.blocking', { count: blocking }) : null,
                            warnings > 0 ? t('review.checks.summary.warnings', { count: warnings }) : null,
                        ]
                            .filter(Boolean)
                            .join(' · ')}
                    </span>
                )}
                {isDirty && <span>{t('review.checks.summary.unsaved')}</span>}
            </div>
        </div>
    );
}
