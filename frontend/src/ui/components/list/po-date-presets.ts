import { endOfMonth, endOfWeek, startOfMonth, startOfWeek, type CalendarDate } from '@internationalized/date';

export const datePresetKeys = ['today', 'yesterday', 'thisWeek', 'lastWeek', 'thisMonth', 'lastMonth'] as const;
export type DatePreset = (typeof datePresetKeys)[number];

export function getDatePreset(preset: DatePreset, current: CalendarDate) {
    switch (preset) {
        case 'today':
            return { start: current, end: current };
        case 'yesterday': {
            const date = current.subtract({ days: 1 });
            return { start: date, end: date };
        }
        case 'thisWeek':
        case 'lastWeek': {
            const date = preset === 'lastWeek' ? current.subtract({ weeks: 1 }) : current;
            return { start: startOfWeek(date, 'en-GB'), end: endOfWeek(date, 'en-GB') };
        }
        case 'thisMonth':
        case 'lastMonth': {
            const date = preset === 'lastMonth' ? current.subtract({ months: 1 }) : current;
            return { start: startOfMonth(date), end: endOfMonth(date) };
        }
    }
}
