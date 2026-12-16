import { formatCalendarDate, formatDate, formatTime } from '@/core/date-time/format';
import { calendarDateSchema } from '@/core/date-time/schemas';
import { formatINRAmount } from '@/core/formatting/currency';

/** Application amounts always use INR. */
export const formatOrderAmount = formatINRAmount;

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
