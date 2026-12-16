import { formatINRAmount } from '@/core/formatting/currency';
import { formatDate, formatTime } from '@/core/date-time/format';
import type { RequestSummary } from '@/infra/api/po-automation/contracts/requests';

/** Combine the source quantity and unit without inferring a unit from the pack size. */
export function formatRequestQuantity(quantity: string | null, uom: string | null): string {
    // Wire decimals are strings; formatting them directly preserves all significant digits.
    const [integer, fraction = ''] = quantity?.split('.') ?? ['—'];
    const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const decimals = fraction.replace(/0+$/, '');
    const amount = decimals ? `${grouped}.${decimals}` : grouped;
    const unit = uom?.trim();
    return unit ? `${amount} ${unit}` : amount;
}

/** Application amounts always use INR. */
export const formatRequestAmount = formatINRAmount;

/** Formats the source timestamp in the browser's timezone, without assuming an origin timezone. */
export function formatRequestReceivedAt(timestamp: string): { date: string; time: string } {
    const date = new Date(timestamp);
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    return { date: formatDate(date, { timeZone }), time: formatTime(date, { timeZone }) };
}

/** Show actual buyer identity first; fall back to the real filename when extraction is incomplete. */
export function getRequestIdentity(request: RequestSummary): { title: string; subtitle: string } {
    const buyer = request.buyerName?.trim();
    const filename = request.originalFilename?.trim();
    const title = buyer || filename || request.reference;
    const subtitle = request.poNumber?.trim() || (buyer ? filename : null) || request.reference;
    return { title, subtitle };
}
