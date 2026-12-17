import { Button, Chip, Tooltip } from '@heroui/react';
import {
    BadgeCheck,
    CheckCircle2,
    CircleAlert,
    CircleCheck,
    CircleDashed,
    CircleX,
    ShieldCheck,
    TriangleAlert,
} from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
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
import { resolutionActionKey } from './resolution-history';
import { ResolutionHistoryDisclosure } from './resolution-history-disclosure';
import { conversionUnitLabel, formatConversionAmount } from './unit-conversion-format';
import './line-checks.css';

/** True when the line matched our master data on product, price, quantity, unit and tax, with nothing kept as sent. */
export function isLineVerified(check: LineCheck | undefined): boolean {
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

/** One icon beside every product name: a tick when verified, a cross for open issues, a warning otherwise. */
export function LineStatusIcon({ check }: { check: LineCheck | undefined }) {
    const { t } = useTranslation(commonNamespace);
    if (!check) return null;
    const open = openIssues(check);
    const status = isLineVerified(check)
        ? { tone: 'is-verified', Icon: BadgeCheck, label: t('review.checks.verified') }
        : open.length > 0
          ? { tone: 'is-blocking', Icon: CircleX, label: t('review.checks.status.blocking', { count: open.length }) }
          : {
                tone: 'is-warning',
                Icon: TriangleAlert,
                label: t(
                    check.keptIssues.includes('BELOW_ONE_SHIPPER')
                        ? 'review.checks.status.keptBelowOne'
                        : check.keptIssues.length > 0
                          ? 'review.checks.status.kept'
                          : 'review.checks.status.notChecked',
                ),
            };
    return (
        <Tooltip delay={200}>
            <Tooltip.Trigger>
                <span className={`po-line-status ${status.tone}`} role="img" tabIndex={0} aria-label={status.label}>
                    <status.Icon size={16} aria-hidden="true" />
                </span>
            </Tooltip.Trigger>
            <Tooltip.Content>{status.label}</Tooltip.Content>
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
            {/* A kept decision is shown only when the line is expanded. */}
            {openIssues(check).map((issue) => (
                <Chip key={issue} size="sm" variant="soft" color="danger">
                    {t(`review.checks.flags.${lineIssueKey[issue]}`)}
                </Chip>
            ))}
        </div>
    );
}

type CheckState = 'pass' | 'fail' | 'skip' | 'kept';

export type LineResolveHandler = (
    lineNumber: number,
    issue: LineIssue,
    action: ResolutionAction,
    confirmation?: { conversion: UnitConversion; priceBasisConfirmed?: true },
) => void;

/** The "Unit differs" row: the same label-and-actions row as every other issue, with any extra step inline. */
function UnitDiffersRow({
    check,
    isDisabled,
    error,
    onResolve,
}: {
    check: LineCheck;
    isDisabled: boolean;
    error?: string;
    onResolve: LineResolveHandler;
}) {
    const { t } = useTranslation(commonNamespace);
    const [priceBasisConfirmed, setPriceBasisConfirmed] = useState(false);
    const conversion = check.unitConversion;
    const target = conversion ? formatConversionAmount(t, conversion.quantity, conversion.standardUnit) : null;
    const label = t(`review.checks.flags.${lineIssueKey.UNIT_MISMATCH}`);
    return (
        <div
            className="po-line-check-action-row"
            role="group"
            aria-label={t('review.resolutions.resolveIssue', { issue: label })}
        >
            <span>{label}</span>
            <div className="po-line-check-unit-fix">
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
                <div className="po-line-check-action-buttons">
                    {conversion && target && (
                        <Button
                            size="sm"
                            variant="secondary"
                            isDisabled={
                                isDisabled || (conversion.requiresPriceBasisConfirmation && !priceBasisConfirmed)
                            }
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
                    {/* A unit we do not stock: the reviewer restates the line in one of our units. */}
                    {!conversion && (
                        <Button
                            size="sm"
                            variant="secondary"
                            isDisabled={isDisabled}
                            onPress={() => onResolve(check.lineNumber, 'UNIT_MISMATCH', 'CONVERT_TO_OUR_UNIT')}
                        >
                            {t('review.resolutions.actions.convertToOurUnit')}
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
                </div>
                {error && (
                    <p role="alert" className="po-line-conversion-error">
                        {error}
                    </p>
                )}
            </div>
        </div>
    );
}

/** What the line was compared with, the actions that resolve its open issues, and what was already done. */
export function LineCheckDetails({
    check,
    item,
    resolutions,
    onResolve,
    onCreateProduct,
    resolveDisabledReason,
    conversionError,
}: {
    check: LineCheck;
    item: POItem;
    resolutions: LineResolution[];
    /** Omitted when the request can no longer be changed. */
    onResolve?: LineResolveHandler;
    onCreateProduct?: (lineNumber: number, issue: 'MISSING_CODE' | 'NOT_SUPPLIED') => void;
    resolveDisabledReason?: string | null;
    conversionError?: string;
}) {
    const { t } = useTranslation(commonNamespace);
    const headingId = useId();
    const matched = check.productMatchStatus === 'MATCHED';
    const open = openIssues(check);
    const needsConversion = open.includes('UNIT_MISMATCH') || open.includes('MISSING_UNIT');
    const confirmedConversion = [...resolutions]
        .reverse()
        .find(
            ({ unitConversion }) =>
                unitConversion?.productId === check.productId &&
                formatRequestQuantity(unitConversion.quantity, unitConversion.standardUnit) ===
                    formatRequestQuantity(item.quantity, item.uom),
        )?.unitConversion;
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
    // A check that passes because of a recorded decision says what was done; a later edit makes it a plain check.
    const decided = (actions: readonly string[], current: string | null) =>
        [...resolutions]
            .reverse()
            .find(
                (entry) =>
                    actions.includes(entry.action) &&
                    entry.newValue !== null &&
                    current !== null &&
                    (Number.isNaN(Number(current))
                        ? entry.newValue.trim().toUpperCase() === current.trim().toUpperCase()
                        : Number(entry.newValue) === Number(current)),
            );
    const unitName = (unit: string | null) => (unit ? conversionUnitLabel(t, unit, 2) : '—');

    if (check.productMatchStatus === 'MISSING_CODE') {
        point('product', t('review.checks.product.missingCode'), 'fail');
    } else if (check.productMatchStatus === 'NOT_SUPPLIED') {
        point('product', t('review.checks.product.notSupplied', { code: item.productCode ?? '' }), 'fail');
    } else if (check.productName === null) {
        point('product', t('review.checks.product.removed'), 'fail');
    } else {
        const mapped = decided(['MAP_PRODUCT'], item.productCode);
        point(
            'product',
            t(mapped ? 'review.checks.product.mapped' : 'review.checks.product.pass', {
                name: check.productName,
                code: item.productCode ?? '',
            }),
            'pass',
        );
    }

    const ours = formatINRAmount(check.expectedUnitPrice);
    const price = formatINRAmount(item.unitPrice, 4);
    const slab = Number(check.discountPct ?? 0);
    const slabText = slab > 0 ? t('review.checks.price.slab', { discount: `${slab}%` }) : '';
    const productUnit = check.productUom ?? '';
    if (!matched) point('price', waiting, 'skip');
    else if (check.priceStatus === 'NOT_CHECKED')
        point(
            'price',
            t(needsConversion ? 'review.conversion.checkAfterConversion' : 'review.checks.price.notChecked'),
            'skip',
        );
    else if (check.priceStatus === 'MATCH') {
        const used = decided(['USE_OUR_PRICE'], item.unitPrice);
        point(
            'price',
            used
                ? used.oldValue
                    ? t('review.checks.price.resolved', {
                          price,
                          unit: productUnit,
                          old: formatINRAmount(used.oldValue, 4),
                      })
                    : t('review.checks.price.resolvedMissing', { price, unit: productUnit })
                : slab > 0
                  ? t('review.checks.price.passDiscount', { price, unit: productUnit, discount: `${slab}%` })
                  : t('review.checks.price.pass', { price, unit: productUnit }),
            'pass',
        );
    } else if (check.priceStatus === 'MISSING_PO_PRICE')
        point('price', t('review.checks.price.missing', { ours, unit: productUnit }), 'fail');
    else {
        const difference = Number(item.unitPrice) - Number(check.expectedUnitPrice);
        point(
            'price',
            t(difference > 0 ? 'review.checks.price.higher' : 'review.checks.price.lower', {
                price,
                ours,
                unit: productUnit,
                slab: slabText,
                difference: formatINRAmount(Math.abs(difference).toFixed(2)),
            }),
            'fail',
        );
    }

    const quantity = formatRequestQuantity(item.quantity, null);
    const keptQuantity = check.keptIssues.find(
        (issue) => issue === 'NOT_FULL_SHIPPERS' || issue === 'BELOW_ONE_SHIPPER',
    );
    if (!matched) point('quantity', waiting, 'skip');
    else if (keptQuantity)
        point(
            'quantity',
            t(
                keptQuantity === 'BELOW_ONE_SHIPPER'
                    ? 'review.checks.quantity.keptBelowOne'
                    : 'review.checks.quantity.keptNotFull',
                { quantity, unit: productUnit, size: check.shipperSize },
            ),
            'kept',
        );
    else if (check.quantityStatus === 'NOT_CHECKED')
        point(
            'quantity',
            t(needsConversion ? 'review.conversion.checkAfterConversion' : 'review.checks.quantity.notChecked'),
            'skip',
        );
    else if (check.quantityStatus === 'FULL_SHIPPERS') {
        const cartons = check.shipperSize ? Number(item.quantity) / check.shipperSize : 0;
        const rounded = decided(['APPLY_ROUNDED_QTY', 'ROUND_UP_TO_ONE_SHIPPER'], item.quantity);
        const roundedKey = rounded?.action === 'ROUND_UP_TO_ONE_SHIPPER' ? 'roundedUp' : rounded ? 'rounded' : 'pass';
        point(
            'quantity',
            t(`review.checks.quantity.${roundedKey}`, {
                quantity,
                unit: productUnit,
                count: cartons,
                size: check.shipperSize,
                old: rounded ? formatRequestQuantity(rounded.oldValue, null) : '',
            }),
            'pass',
        );
    } else if (check.quantityStatus === 'BELOW_ONE_SHIPPER')
        point(
            'quantity',
            t('review.checks.quantity.belowOne', { quantity, unit: productUnit, size: check.shipperSize }),
            'fail',
        );
    else
        point(
            'quantity',
            t('review.checks.quantity.notFull', {
                quantity,
                unit: productUnit,
                size: check.shipperSize,
                suggested: formatRequestQuantity(check.suggestedQuantity, null),
                count: check.shipperSize ? Number(check.suggestedQuantity) / check.shipperSize : 0,
            }),
            'fail',
        );

    if (!matched) point('unit', waiting, 'skip');
    else if (check.unitStatus === 'MATCH')
        point(
            'unit',
            confirmedConversion
                ? t('review.checks.unit.converted', {
                      ordered: confirmedConversion.alternateUnit
                          ? formatConversionAmount(
                                t,
                                confirmedConversion.sourceQuantity,
                                confirmedConversion.alternateUnit,
                            )
                          : formatRequestQuantity(confirmedConversion.sourceQuantity, null),
                      target: formatConversionAmount(t, confirmedConversion.quantity, confirmedConversion.standardUnit),
                  })
                : decided(['USE_OUR_UNIT'], item.uom)
                  ? t('review.checks.unit.setToOurs', { unit: check.productUom })
                  : t('review.checks.unit.pass', { unit: check.productUom }),
            'pass',
        );
    else if (check.unitStatus === 'MISSING')
        point('unit', t('review.checks.unit.missing', { unit: unitName(check.productUom) }), 'fail');
    else if (check.unitStatus === 'MISMATCH') point('unit', unitMismatchText(), 'fail');
    else point('unit', t('review.checks.unit.notChecked'), 'skip');

    function unitMismatchText() {
        const conversion = check.unitConversion;
        if (!conversion) {
            const problem = check.unitConversionProblem ?? 'MISSING_RULE';
            return t(`review.conversion.problems.${problem}`, { from: item.uom, to: check.productUom });
        }
        const target = formatConversionAmount(t, conversion.quantity, conversion.standardUnit);
        return t('review.checks.unit.convert', {
            ordered: formatConversionAmount(t, conversion.sourceQuantity, conversion.alternateUnit),
            from: conversionUnitLabel(t, conversion.alternateUnit),
            factor: formatRequestQuantity(conversion.factor, null),
            to: conversionUnitLabel(t, conversion.standardUnit, Number(conversion.factor)),
            target:
                conversion.unitPrice === null
                    ? target
                    : t('review.checks.unit.convertedPrice', {
                          target,
                          price: formatINRAmount(conversion.unitPrice, 4),
                      }),
        });
    }

    const percent = (value: string | null) => (value === null ? '—' : `${trimDecimal(value)}%`);
    const ourRate = percent(check.expectedTaxRate);
    if (!matched) point('tax', waiting, 'skip');
    else if (check.taxStatus === 'MATCH') {
        const used = decided(['USE_OUR_TAX_RATE'], item.taxRate);
        point(
            'tax',
            used
                ? used.oldValue
                    ? t('review.checks.tax.resolved', { rate: percent(item.taxRate), old: percent(used.oldValue) })
                    : t('review.checks.tax.resolvedMissing', { rate: percent(item.taxRate) })
                : t('review.checks.tax.pass', { rate: percent(item.taxRate) }),
            'pass',
        );
    } else if (check.taxStatus === 'MISMATCH')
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
                const Icon =
                    entry.state === 'pass' || entry.state === 'kept'
                        ? CircleCheck
                        : entry.state === 'fail'
                          ? CircleX
                          : CircleDashed;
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
    // Every open issue, a different unit included, is one row: its name, then the actions that resolve it.
    return (
        <section className={`po-line-check-details ${tone}`} aria-labelledby={headingId}>
            <h4 id={headingId}>
                <ShieldCheck size={15} aria-hidden="true" />
                {t('review.checks.title')}
            </h4>
            {checkList}
            {onResolve && open.length > 0 && (
                <div className="po-line-check-actions">
                    {open.map((issue) =>
                        issue === 'UNIT_MISMATCH' ? (
                            <UnitDiffersRow
                                key={`${issue}-${JSON.stringify(check.unitConversion)}`}
                                check={check}
                                isDisabled={Boolean(resolveDisabledReason)}
                                error={conversionError}
                                onResolve={onResolve}
                            />
                        ) : (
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
                                    {(issue === 'MISSING_CODE' || issue === 'NOT_SUPPLIED') && onCreateProduct && (
                                        <Button
                                            size="sm"
                                            variant="secondary"
                                            isDisabled={Boolean(resolveDisabledReason)}
                                            onPress={() => onCreateProduct(check.lineNumber, issue)}
                                        >
                                            {t('review.resolutions.createProduct')}
                                        </Button>
                                    )}
                                    {allowedActions[issue].map((action) => (
                                        <Button
                                            key={action}
                                            size="sm"
                                            variant={action === 'REMOVE_LINE' ? 'danger-soft' : 'secondary'}
                                            isDisabled={Boolean(resolveDisabledReason)}
                                            onPress={() => onResolve(check.lineNumber, issue, action)}
                                        >
                                            {t(`review.resolutions.actions.${resolutionActionKey[action]}`, {
                                                unit: unitName(check.productUom),
                                            })}
                                        </Button>
                                    ))}
                                </div>
                            </div>
                        ),
                    )}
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
