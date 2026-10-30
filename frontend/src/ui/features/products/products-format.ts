import { formatDate } from '@/core/date-time/format';

export function formatProductUpdatedAt(value: string): string {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    return formatDate(new Date(value), { timeZone });
}
