import { getDayOfWeek, getLocalTimeZone, parseDate, today, type CalendarDate } from '@internationalized/date';

export function planningToday() {
    return today(getLocalTimeZone());
}

export function upcomingRequestedDate(requestedDate: string | null, current: CalendarDate) {
    if (!requestedDate) return null;
    const requested = parseDate(requestedDate);
    return requested.compare(current) >= 0 ? requested : null;
}

export function nextWorkingDay(current: CalendarDate): CalendarDate | null {
    const weekday = getDayOfWeek(current, 'en-GB', 'mon');
    const next = current.add({ days: weekday < 4 ? 1 : 7 - weekday });
    return next.compare(current) > 0 ? next : null;
}
