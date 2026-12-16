import { parseDate } from '@internationalized/date';
import { describe, expect, it } from 'vitest';
import { getDatePreset, type DatePreset } from './po-date-presets';

describe('PO date presets use inclusive calendar dates and Monday–Sunday weeks', () => {
    it.each<[DatePreset, string, string, string]>([
        ['today', '2026-10-15', '2026-10-15', '2026-10-15'],
        ['yesterday', '2026-01-01', '2025-12-31', '2025-12-31'],
        ['thisWeek', '2026-10-18', '2026-10-12', '2026-10-18'],
        ['lastWeek', '2026-01-01', '2025-12-22', '2025-12-28'],
        ['thisMonth', '2024-02-29', '2024-02-01', '2024-02-29'],
        ['lastMonth', '2024-03-31', '2024-02-01', '2024-02-29'],
        ['lastMonth', '2026-03-31', '2026-02-01', '2026-02-28'],
        ['lastMonth', '2026-01-15', '2025-12-01', '2025-12-31'],
    ])('%s on %s gives %s through %s', (preset, current, start, end) => {
        const result = getDatePreset(preset, parseDate(current));
        expect([result.start.toString(), result.end.toString()]).toEqual([start, end]);
    });
});
