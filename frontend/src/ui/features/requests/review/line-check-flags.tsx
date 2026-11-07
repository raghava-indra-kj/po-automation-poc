import { Button, Chip, Tooltip } from '@heroui/react';
import { BadgeCheck, CheckCircle2, CircleAlert, CircleCheck, CircleDashed, CircleX, ShieldCheck } from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { POItem } from '@/infra/api/po-automation/contracts/common';
import type { LineCheck } from '@/infra/api/po-automation/contracts/line-checks';
import {
    allowedActions,
    type LineIssue,
    type LineResolution,
    type ResolutionAction,
    type UnitConversion,
} from '@/infra/api/po-automation/contracts/resolutions';
import { formatINRAmount } from '@/core/formatting/currency';
import { trimDecimal } from '@/core/formatting/decimal';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { formatRequestQuantity } from '../requests-format';
import { lineIssueKey, openIssues, summarizeLineChecks } from './line-check-issues';
import { AddConversionRule } from './add-conversion-rule';
import { resolutionActionKey } from './resolution-history';
import { ResolutionHistoryDisclosure } from './resolution-history-disclosure';
import { conversionUnitLabel, formatConversionAmount, formatConversionLine } from './unit-conversion-format';
import './line-checks.css';

/** True when the line matched our master data on product, price, quantity, unit and tax, with nothing kept as sent. */
export function isLineVerified(check: LineCheck | undefined): check is LineCheck {
    return (
        check !== undefined &&
        check.productMatchStatus === 'MATCHED' &&
        check.issues.length === 0 &&
        check.keptIssues.length === 0 &&
        check.priceStatus !== 'NOT_CHECKED' &&
        check.quantityStatus !== 'NOT_CHECKED' &&
        check.taxStatus === 'MATCH'
    );
}

/** A quiet tick beside the product name; the reason is in the tooltip. */
export function LineVerifiedBadge({ check }: { check: LineCheck | undefined }) {
    const { t } = useTranslation(commonNamespace);
    if (!isLineVerified(check)) return null;
    return (
        <Tooltip delay={200}>
            <Tooltip.Trigger>
                <span className="po-line-verified" role="img" tabIndex={0} aria-label={t('review.checks.verified')}>
                    <BadgeCheck size={16} aria-hidden="true" />
                </span>
            </Tooltip.Trigger>
            <Tooltip.Content>{t('review.checks.verified')}</Tooltip.Content>
        </Tooltip>
    );
}

/** Flags for an item row: only problems are shown, so a line without flags passed its checks. */
export function LineCheckFlags({ check }: { check: LineCheck | undefined }) {
    const { t } = useTranslation(commonNamespace);
    if (!check) return null;
    if (check.issues.length === 0) {
        // A matched line without a quantity could not be checked against prices and shippers.
        const notChecked = check.priceStatus === 'NOT_CHECKED' || check.quantityStatus === 'NOT_CHECKED';
        if (!notChecked) return null;
        return (
            <div className="po-line-check-flags">
                <Chip size="sm" variant="soft" color="default">
                    {t('review.checks.flags.notChecked')}
                </Chip>
            </div>
        );
    }
    return (
        <div className="po-line-check-flags">
            {openIssues(check).map((issue) => (
                <Chip key={issue} size="sm" variant="soft" color="danger">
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

type CheckState = 'pass' | 'fail' | 'skip';

export type LineResolveHandler = (
    lineNumber: number,
    issue: LineIssue,
    action: ResolutionAction,
    confirmation?: { conversion: UnitConversion; priceBasisConfirmed?: true },
) => void;

function UnitConversionDetails({
    check,
    item,
    isDisabled,
    error,
    onResolve,
    checks,
}: {
    check: LineCheck;
    item: POItem;
    isDisabled: boolean;
    error?: string;
    onResolve: LineResolveHandler;
    /** The full list of checks, kept behind "More details". */
    checks: ReactNode;
}) {
    const { t } = useTranslation(commonNamespace);
    const [priceBasisConfirmed, setPriceBasisConfirmed] = useState(false);
    const [expanded, setExpanded] = useState(false);
    const detailsId = useId();
    const conversion = check.unitConversion;
    const problem = check.unitConversionProblem ?? (item.uom?.trim() ? 'MISSING_RULE' : 'MISSING_UNIT');
    const target = conversion ? formatConversionAmount(t, conversion.quantity, conversion.standardUnit) : null;
    const productLink = check.productId !== null && (
        <Link to={`/products?edit=${check.productId}`} target="_blank" rel="noopener noreferrer">
            {t('review.conversion.viewProduct')}
        </Link>
    );
    return (
        <div className="po-line-conversion" role="group" aria-label={t('review.conversion.title')}>
            <p className="po-line-conversion-message">
                {conversion && target
                    ? t('review.conversion.message', {
                          ordered: formatConversionAmount(t, conversion.sourceQuantity, conversion.alternateUnit),
                          unit: conversionUnitLabel(t, conversion.standardUnit),
                          target,
                      })
                    : t(`review.conversion.problems.${problem}`, { from: item.uom, to: check.productUom })}
            </p>
            {conversion?.requiresPriceBasisConfirmation && (
                <label className="po-line-conversion-basis">
                    <input
                        type="checkbox"
                        checked={priceBasisConfirmed}
                        disabled={isDisabled}
                        onChange={(event) => setPriceBasisConfirmed(event.target.checked)}
                    />
                    {t('review.conversion.confirmPriceBasis', {
                        unit: conversionUnitLabel(t, conversion.alternateUnit),
                    })}
                </label>
            )}
            <div className="po-line-check-action-buttons po-line-conversion-actions">
                {conversion && target && (
                    <Button
                        size="sm"
                        variant="primary"
                        isDisabled={isDisabled || (conversion.requiresPriceBasisConfirmation && !priceBasisConfirmed)}
                        onPress={() =>
                            onResolve(check.lineNumber, 'UNIT_MISMATCH', 'CONFIRM_CONVERSION', {
                                conversion,
                                ...(priceBasisConfirmed ? { priceBasisConfirmed: true } : {}),
                            })
                        }
                    >
                        {t('review.conversion.convertTo', { target })}
                    </Button>
                )}
                <Button
                    size="sm"
                    variant="danger-soft"
                    isDisabled={isDisabled}
                    onPress={() => onResolve(check.lineNumber, 'UNIT_MISMATCH', 'REMOVE_LINE')}
                >
                    {t('review.resolutions.actions.removeLine')}
                </Button>
                {/* Without a conversion the product's rules are the way forward, so the link stays in view. */}
                {!conversion && productLink}
                <button
                    type="button"
                    className="po-line-more"
                    aria-expanded={expanded}
                    aria-controls={expanded ? detailsId : undefined}
                    onClick={() => setExpanded((current) => !current)}
                >
                    {t(expanded ? 'review.conversion.lessDetails' : 'review.conversion.moreDetails')}
                </button>
            </div>
            {error && (
                <p role="alert" className="po-line-conversion-error">
                    {error}
                </p>
            )}
            {problem === 'MISSING_RULE' &&
                !conversion &&
                check.productId !== null &&
                item.uom?.trim() &&
                check.productUom && (
                    <AddConversionRule
                        key={check.productId}
                        productId={check.productId}
                        productName={check.productName}
                        fromUnit={item.uom.trim()}
                        toUnit={check.productUom}
                        isDisabled={isDisabled}
                    />
                )}
            {expanded && (
                <div id={detailsId} className="po-line-conversion-more">
                    {conversion && (
                        <>
                            <p className="po-line-conversion-line">
                                <span>
                                    {formatConversionLine(
                                        t,
                                        conversion.sourceQuantity,
                                        conversion.alternateUnit,
                                        conversion.sourceUnitPrice,
                                        !conversion.requiresPriceBasisConfirmation || priceBasisConfirmed,
                                    )}
                                </span>
                                <span aria-hidden="true">→</span>
                                <strong>
                                    {formatConversionLine(
                                        t,
                                        conversion.quantity,
                                        conversion.standardUnit,
                                        conversion.unitPrice,
                                    )}
                                </strong>
                            </p>
                            <p className="po-line-conversion-rule">
                                {t('review.conversion.rule', {
                                    from: conversionUnitLabel(t, conversion.alternateUnit),
                                    factor: formatRequestQuantity(conversion.factor, null),
                                    to: conversionUnitLabel(t, conversion.standardUnit, Number(conversion.factor)),
                                })}{' '}
                                {productLink}
                            </p>
                        </>
                    )}
                    {checks}
                </div>
            )}
        </div>
    );
}

/** What the line was compared with, the actions that resolve its open issues, and what was already done. */
export function LineCheckDetails({
    check,
    item,
    resolutions,
    onResolve,
    resolveDisabledReason,
    conversionError,
}: {
    check: LineCheck;
    item: POItem;
    resolutions: LineResolution[];
    /** Omitted when the request can no longer be changed. */
    onResolve?: LineResolveHandler;
    resolveDisabledReason?: string | null;
    conversionError?: string;
}) {
    const { t } = useTranslation(commonNamespace);
    const headingId = useId();
    const matched = check.productMatchStatus === 'MATCHED';
    const open = openIssues(check);
    const needsConversion = open.includes('UNIT_MISMATCH');
    const conversionConfirmed = resolutions.some(
        ({ unitConversion }) =>
            unitConversion?.productId === check.productId &&
            formatRequestQuantity(unitConversion.quantity, unitConversion.standardUnit) ===
                formatRequestQuantity(item.quantity, item.uom),
    );
    // Every check is a point: passed, failed, or not checked (for example when the line has no quantity).
    const points: { key: string; label: string; text: string; state: CheckState }[] = [];
    const labels = {
        product: t('review.checks.product.label'),
        price: t('review.checks.price.label'),
        quantity: t('review.checks.quantity.label'),
        unit: t('review.checks.unit.label'),
        tax: t('review.checks.tax.label'),
    };
    const point = (key: keyof typeof labels, text: string, state: CheckState) =>
        points.push({ key, label: labels[key], text, state });
    const waiting = t('review.checks.waitingForProduct');

    if (check.productMatchStatus === 'MISSING_CODE') {
        point('product', t('review.checks.product.missingCode'), 'fail');
    } else if (check.productMatchStatus === 'NOT_SUPPLIED') {
        point('product', t('review.checks.product.notSupplied', { code: item.productCode ?? '' }), 'fail');
    } else if (check.productName === null) {
        point('product', t('review.checks.product.removed'), 'fail');
    } else {
        point('product', check.productName, 'pass');
    }

    const ours = formatINRAmount(check.expectedUnitPrice);
    const price = formatINRAmount(item.unitPrice, 4);
    const slab = Number(check.discountPct ?? 0);
    const slabText = slab > 0 ? ` ${t('review.checks.price.slab', { discount: `${slab}%` })}` : '';
    if (!matched) point('price', waiting, 'skip');
    else if (check.priceStatus === 'NOT_CHECKED')
        point(
            'price',
            t(needsConversion ? 'review.conversion.checkAfterConversion' : 'review.checks.price.notChecked'),
            'skip',
        );
    else if (check.priceStatus === 'MATCH')
        point('price', t('review.checks.price.pass', { price, slab: slabText }), 'pass');
    else if (check.priceStatus === 'MISSING_PO_PRICE')
        point('price', t('review.checks.price.missing', { ours }), 'fail');
    else {
        const difference = Number(item.unitPrice) - Number(check.expectedUnitPrice);
        point(
            'price',
            t(difference > 0 ? 'review.checks.price.higher' : 'review.checks.price.lower', {
                price,
                ours,
                slab: slabText,
                difference: formatINRAmount(Math.abs(difference).toFixed(2)),
            }),
            'fail',
        );
    }

    const quantity = formatRequestQuantity(item.quantity, null);
    if (!matched) point('quantity', waiting, 'skip');
    else if (check.quantityStatus === 'NOT_CHECKED')
        point(
            'quantity',
            t(needsConversion ? 'review.conversion.checkAfterConversion' : 'review.checks.quantity.notChecked'),
            'skip',
        );
    else if (check.quantityStatus === 'FULL_SHIPPERS')
        point('quantity', t('review.checks.quantity.pass', { quantity, size: check.shipperSize }), 'pass');
    else if (check.quantityStatus === 'BELOW_ONE_SHIPPER')
        point('quantity', t('review.checks.quantity.belowOne', { quantity, size: check.shipperSize }), 'fail');
    else
        point(
            'quantity',
            t('review.checks.quantity.notFull', {
                quantity,
                size: check.shipperSize,
                suggested: formatRequestQuantity(check.suggestedQuantity, null),
            }),
            'fail',
        );

    if (!matched) point('unit', waiting, 'skip');
    else if (check.unitStatus === 'MATCH')
        point(
            'unit',
            conversionConfirmed
                ? t('review.conversion.confirmed')
                : t('review.checks.unit.pass', { unit: check.productUom }),
            'pass',
        );
    else if (needsConversion && !item.uom?.trim()) point('unit', t('review.conversion.problems.MISSING_UNIT'), 'fail');
    else if (check.unitStatus === 'MISMATCH')
        point('unit', t('review.checks.unit.mismatch', { ordered: item.uom, unit: check.productUom }), 'fail');
    else point('unit', t('review.checks.unit.notChecked'), 'skip');

    const percent = (value: string | null) => (value === null ? '—' : `${trimDecimal(value)}%`);
    const ourRate = percent(check.expectedTaxRate);
    if (!matched) point('tax', waiting, 'skip');
    else if (check.taxStatus === 'MATCH')
        point('tax', t('review.checks.tax.pass', { rate: percent(item.taxRate) }), 'pass');
    else if (check.taxStatus === 'MISMATCH')
        point('tax', t('review.checks.tax.mismatch', { rate: percent(item.taxRate), ours: ourRate }), 'fail');
    else if (check.taxStatus === 'MISSING_PO_TAX')
        point('tax', t('review.checks.tax.missing', { ours: ourRate }), 'fail');
    else
        point(
            'tax',
            t(needsConversion ? 'review.conversion.checkAfterConversion' : 'review.checks.tax.notChecked'),
            'skip',
        );

    const tone = open.length > 0 ? 'is-blocking' : 'is-clear';
    const checkList = (
        <ul className="po-check-list">
            {points.map((entry) => {
                const Icon = entry.state === 'pass' ? CircleCheck : entry.state === 'fail' ? CircleX : CircleDashed;
                return (
                    <li key={entry.key} className={`is-${entry.state}`}>
                        <Icon size={16} aria-hidden="true" />
                        <strong>{entry.label}</strong>
                        <span>
                            <span className="sr-only">{t(`review.checks.state.${entry.state}`)}: </span>
                            {entry.text}
                        </span>
                    </li>
                );
            })}
        </ul>
    );
    // A line whose unit must be fixed shows one sentence and its actions; the checks wait behind "More details".
    const unitFix = needsConversion && Boolean(onResolve);
    const otherIssues = open.filter((issue) => issue !== 'UNIT_MISMATCH');

    return (
        <section
            className={`po-line-check-details ${tone}`}
            aria-labelledby={unitFix ? undefined : headingId}
            aria-label={unitFix ? t('review.checks.title') : undefined}
        >
            {!unitFix && (
                <h4 id={headingId}>
                    <ShieldCheck size={15} aria-hidden="true" />
                    {t('review.checks.title')}
                </h4>
            )}
            {!unitFix && checkList}
            {onResolve && open.length > 0 && (
                <div className={unitFix ? 'po-line-check-actions is-unit-fix' : 'po-line-check-actions'}>
                    {unitFix && (
                        <UnitConversionDetails
                            key={JSON.stringify(check.unitConversion)}
                            check={check}
                            item={item}
                            isDisabled={Boolean(resolveDisabledReason)}
                            error={conversionError}
                            onResolve={onResolve}
                            checks={checkList}
                        />
                    )}
                    {otherIssues.map((issue) => (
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
            <ResolutionHistoryDisclosure resolutions={resolutions} showLine={false} />
        </section>
    );
}

/** Counts across all saved lines; unsaved edits are checked when they are saved. */
export function LineChecksSummary({ checks, isDirty }: { checks: LineCheck[]; isDirty: boolean }) {
    const { t } = useTranslation(commonNamespace);
    if (checks.length === 0) return null;
    const { blocking, kept, linesWithIssues } = summarizeLineChecks(checks);
    const clear = blocking === 0;
    // Nothing to report when every line is fine and there are no unsaved edits.
    if (clear && kept === 0 && !isDirty) return null;
    const Icon = clear ? CheckCircle2 : CircleAlert;
    return (
        <div
            className={`po-line-checks-summary ${clear ? 'is-clear' : 'is-blocking'}`}
            role="status"
            aria-label={t('review.checks.title')}
        >
            <span className="po-line-checks-summary-icon" aria-hidden="true">
                <Icon size={16} />
            </span>
            <div className="po-line-checks-summary-copy">
                <strong>
                    {!clear
                        ? t('review.checks.summary.issues', { count: linesWithIssues })
                        : kept > 0
                          ? t('review.checks.summary.resolved')
                          : t('review.checks.summary.unsaved')}
                </strong>
                {blocking > 0 && <span>{t('review.checks.summary.resolveBeforeAccept')}</span>}
                {isDirty && (!clear || kept > 0) && <span>{t('review.checks.summary.unsaved')}</span>}
            </div>
            {(blocking > 0 || kept > 0) && (
                <div className="po-line-checks-summary-counts">
                    {blocking > 0 && (
                        <span className="is-blocking">{t('review.checks.summary.blocking', { count: blocking })}</span>
                    )}
                    {kept > 0 && <span>{t('review.checks.summary.kept', { count: kept })}</span>}
                </div>
            )}
        </div>
    );
}
