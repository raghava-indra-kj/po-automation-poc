import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import type {
    CustomerAction,
    CustomerIssue,
    LineIssue,
    LineResolution,
    ResolutionAction,
} from '@/infra/api/po-automation/contracts/resolutions';
import { formatINRAmount } from '@/core/formatting/currency';
import { trimDecimal } from '@/core/formatting/decimal';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { formatRequestQuantity, formatRequestReceivedAt } from '../requests-format';
import { lineIssueKey } from './line-check-issues';
import { formatConversionValues } from './unit-conversion-format';
import './line-checks.css';

/** Translation keys under `review.resolutions.actions` and `review.resolutions.history`. */
export const resolutionActionKey = {
    USE_OUR_PRICE: 'useOurPrice',
    MAP_PRODUCT: 'mapProduct',
    REMOVE_LINE: 'removeLine',
    APPLY_ROUNDED_QTY: 'applyRoundedQty',
    ROUND_UP_TO_ONE_SHIPPER: 'roundUpToOneShipper',
    KEEP_AS_ORDERED: 'keepAsOrdered',
    CONFIRM_CONVERSION: 'confirmConversion',
    USE_OUR_TAX_RATE: 'useOurTaxRate',
    USE_OUR_UNIT: 'useOurUnit',
    CONVERT_TO_OUR_UNIT: 'convertToOurUnit',
    LINK_CUSTOMER: 'linkCustomer',
    CREATE_CUSTOMER: 'createCustomer',
    LINK_ADDRESS: 'linkAddress',
    ADD_ADDRESS: 'addAddress',
} as const satisfies Record<ResolutionAction | CustomerAction, string>;

/** Translation keys under `review.checks.flags`, for line and request-level issues. */
export const resolutionIssueKey = {
    ...lineIssueKey,
    NEW_CUSTOMER: 'newCustomer',
    NEW_ADDRESS: 'newAddress',
} as const satisfies Record<LineIssue | CustomerIssue, string>;

function displayValue(resolution: LineResolution, value: string | null): string {
    if (value === null) return '—';
    if (resolution.field === 'unit_price') return formatINRAmount(value);
    if (resolution.field === 'quantity') return formatRequestQuantity(value, null);
    if (resolution.field === 'tax_rate') return `${trimDecimal(value)}%`;
    return value;
}

/** A plain sentence for what was done, e.g. "Used our price: ₹245.00 → ₹254.80". */
export function describeResolution(t: TFunction<'common'>, resolution: LineResolution): string {
    const conversion = resolution.unitConversion;
    if ((resolution.action === 'CONFIRM_CONVERSION' || resolution.action === 'CONVERT_TO_OUR_UNIT') && conversion) {
        return t('review.resolutions.history.conversionValues', {
            old: formatConversionValues(
                t,
                conversion.sourceQuantity,
                conversion.alternateUnit,
                conversion.sourceUnitPrice,
            ),
            new: formatConversionValues(t, conversion.quantity, conversion.standardUnit, conversion.unitPrice),
        });
    }
    return t(`review.resolutions.history.${resolutionActionKey[resolution.action]}`, {
        old: displayValue(resolution, resolution.oldValue),
        new: displayValue(resolution, resolution.newValue),
    });
}

/** Recorded reviewer actions, oldest first; `showLine` adds the line number for a whole-order list. */
export function ResolutionHistory({ resolutions, showLine }: { resolutions: LineResolution[]; showLine: boolean }) {
    const { t } = useTranslation(commonNamespace);
    if (resolutions.length === 0) return null;
    return (
        <ol className="po-resolution-history">
            {resolutions.map((resolution) => {
                const when = formatRequestReceivedAt(resolution.createdAt);
                const issue =
                    resolution.issue === 'UNIT_MISMATCH'
                        ? t(
                              resolution.action === 'CONFIRM_CONVERSION'
                                  ? 'review.conversion.confirmed'
                                  : 'review.conversion.unitDiffers',
                          )
                        : t(`review.checks.flags.${resolutionIssueKey[resolution.issue]}`);
                return (
                    <li key={resolution.id}>
                        <strong>
                            {showLine && resolution.lineNumber !== null
                                ? t('review.resolutions.lineIssue', { number: resolution.lineNumber, issue })
                                : issue}
                        </strong>
                        <span>{describeResolution(t, resolution)}</span>
                        {resolution.note && (
                            <span className="po-resolution-note">
                                {t('review.resolutions.note', { note: resolution.note })}
                            </span>
                        )}
                        <time dateTime={resolution.createdAt}>{`${when.date} · ${when.time}`}</time>
                    </li>
                );
            })}
        </ol>
    );
}
