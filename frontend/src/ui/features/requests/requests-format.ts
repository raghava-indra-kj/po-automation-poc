import { formatCurrency } from '@/core/formatting/currency';
import { formatDate, formatTime } from '@/core/date-time/format';
import type { RequestSummary } from '@/infra/api/po-automation/contracts/requests';

/** Do not infer a currency if the source PO did not provide one. */
export function formatRequestAmount(amount: string | null, currency: string | null): string {
    if (amount === null) return '—';

    const numeric = Number(amount);
    if (!Number.isFinite(numeric) || Math.abs(numeric) > Number.MAX_SAFE_INTEGER) {
        return currency ? `${amount} ${currency}` : amount;
    }

    if (currency) {
        try {
            return formatCurrency(numeric, { currency, locale: currency === 'INR' ? 'en-IN' : 'en-US' });
        } catch {
            return `${amount} ${currency}`;
        }
    }

    return new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(numeric);
}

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
    const title = buyer || filename || `Request #${request.id}`;
    const subtitle = request.poNumber?.trim() || (buyer ? filename : null) || `Request #${request.id}`;
    return { title, subtitle };
}
