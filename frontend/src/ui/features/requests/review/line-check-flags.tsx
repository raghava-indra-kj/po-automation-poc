import { Button, Chip } from '@heroui/react';
import { AlertTriangle, CheckCircle2, CircleAlert, ShieldCheck } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { POItem } from '@/infra/api/po-automation/contracts/common';
import type { LineCheck } from '@/infra/api/po-automation/contracts/line-checks';
import {
    allowedActions,
    type LineIssue,
    type LineResolution,
    type ResolutionAction,
} from '@/infra/api/po-automation/contracts/resolutions';
import { formatINRAmount } from '@/core/formatting/currency';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { formatRequestQuantity } from '../requests-format';
import { isLineLocked, lineIssueKey, lineIssueSeverity, openIssues, summarizeLineChecks } from './line-check-issues';
import { ResolutionHistory, resolutionActionKey } from './resolution-history';
import './line-checks.css';

/** Compact flags for an item row; nothing is shown when the line has not been checked yet. */
export function LineCheckFlags({ check }: { check: LineCheck | undefined }) {
    const { t } = useTranslation(commonNamespace);
    if (!check) return null;
    if (check.issues.length === 0) {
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
            {openIssues(check).map((issue) => (
                <Chip
                    key={issue}
                    size="sm"
                    variant="soft"
                    color={lineIssueSeverity[issue] === 'blocking' ? 'danger' : 'warning'}
                >
                    {t(`review.checks.flags.${lineIssueKey[issue]}`)}
                </Chip>
            ))}
            {check.keptIssues.map((issue) => (
                <Chip key={issue} size="sm" variant="soft" color="default">
                    {t('review.checks.flags.kept', { issue: t(`review.checks.flags.${lineIssueKey[issue]}`) })}
                </Chip>
            ))}
        </div>
    );
}

export type LineResolveHandler = (lineNumber: number, issue: LineIssue, action: ResolutionAction) => void;

/** What the line was compared with, the actions that resolve its open issues, and what was already done. */
export function LineCheckDetails({
    check,
    item,
    resolutions,
    onResolve,
    resolveDisabledReason,
}: {
    check: LineCheck;
    item: POItem;
    resolutions: LineResolution[];
    /** Omitted when the request can no longer be changed. */
    onResolve?: LineResolveHandler;
    resolveDisabledReason?: string | null;
}) {
    const { t } = useTranslation(commonNamespace);
    const headingId = useId();
    const matched = check.productMatchStatus === 'MATCHED';
    const discount = check.discountPct === null ? null : `${Number(check.discountPct)}%`;
    const open = openIssues(check);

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

    let unit: string | null = null;
    if (matched) {
        if (check.unitStatus === 'MATCH') unit = t('review.checks.unit.match', { unit: check.productUom });
        else if (check.unitStatus === 'MISMATCH')
            unit = t('review.checks.unit.mismatch', { ordered: item.uom, unit: check.productUom });
        else unit = t('review.checks.unit.notChecked');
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
                {unit && (
                    <div>
                        <dt>{t('review.checks.unit.label')}</dt>
                        <dd>{unit}</dd>
                    </div>
                )}
            </dl>
            {onResolve && open.length > 0 && (
                <div className="po-line-check-actions">
                    {open.map((issue) => (
                        <div
                            key={issue}
                            className="po-line-check-action-row"
                            role="group"
                            aria-label={t('review.resolutions.resolveIssue', {
                                issue: t(`review.checks.flags.${lineIssueKey[issue]}`),
                            })}
                        >
                            <span>{t(`review.checks.flags.${lineIssueKey[issue]}`)}</span>
                            <div className="po-line-check-action-buttons">
                                {allowedActions[issue].map((action) => (
                                    <Button
                                        key={action}
                                        size="sm"
                                        variant={action === 'REMOVE_LINE' ? 'danger-soft' : 'secondary'}
                                        isDisabled={Boolean(resolveDisabledReason)}
                                        onPress={() => onResolve(check.lineNumber, issue, action)}
                                    >
                                        {t(`review.resolutions.actions.${resolutionActionKey[action]}`)}
                                    </Button>
                                ))}
                            </div>
                        </div>
                    ))}
                    {resolveDisabledReason && <p className="po-line-check-hint">{resolveDisabledReason}</p>}
                </div>
            )}
            {isLineLocked(check) && onResolve && (
                <p className="po-line-check-hint">{t('review.resolutions.lockedFields')}</p>
            )}
            {resolutions.length > 0 && (
                <div className="po-line-check-history">
                    <h5>{t('review.resolutions.title')}</h5>
                    <ResolutionHistory resolutions={resolutions} showLine={false} />
                </div>
            )}
        </section>
    );
}

/** Counts across all saved lines; unsaved edits are checked when they are saved. */
export function LineChecksSummary({ checks, isDirty }: { checks: LineCheck[]; isDirty: boolean }) {
    const { t } = useTranslation(commonNamespace);
    if (checks.length === 0) return null;
    const { blocking, warnings, kept, linesWithIssues } = summarizeLineChecks(checks);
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
                    {!clear
                        ? t('review.checks.summary.issues', { count: linesWithIssues })
                        : kept > 0
                          ? t('review.checks.summary.resolved')
                          : t('review.checks.summary.clear', { count: checks.length })}
                </strong>
                {(!clear || kept > 0) && (
                    <span>
                        {[
                            blocking > 0 ? t('review.checks.summary.blocking', { count: blocking }) : null,
                            warnings > 0 ? t('review.checks.summary.warnings', { count: warnings }) : null,
                            kept > 0 ? t('review.checks.summary.kept', { count: kept }) : null,
                        ]
                            .filter(Boolean)
                            .join(' · ')}
                    </span>
                )}
                {blocking > 0 && <span>{t('review.checks.summary.resolveBeforeAccept')}</span>}
                {isDirty && <span>{t('review.checks.summary.unsaved')}</span>}
            </div>
        </div>
    );
}
