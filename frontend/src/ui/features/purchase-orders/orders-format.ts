import { formatCalendarDate, formatDate, formatTime } from '@/core/date-time/format';
import { calendarDateSchema } from '@/core/date-time/schemas';
import { formatCurrency } from '@/core/formatting/currency';

/** Currency-aware formatting, preserving the numeric value if the currency is missing or unsupported. */
export function formatOrderAmount(amount: string | null, currency: string | null): string {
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

/** PO dates are calendar dates, not UTC instants. Do not shift them into a different day. */
export function formatOrderDate(date: string): string {
    return formatCalendarDate(calendarDateSchema.parse(date));
}

/** Accepted-at is a timezone-aware instant, displayed in the viewer's local timezone. */
export function formatAcceptedAt(timestamp: string): { date: string; time: string } {
    const date = new Date(timestamp);
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    return { date: formatDate(date, { timeZone }), time: formatTime(date, { timeZone }) };
}
