import { describe, expect, it } from 'vitest';
import { formatIssueDuration, formatIssueTimestamp, issueSource, stageLabelKeys } from './processing-format';

describe('processing diagnostics formatting', () => {
    it('uses internal backend record IDs instead of inventing names or filenames', () => {
        expect(issueSource({ sourceDocumentId: 24, gmailMessageId: null })).toEqual({ kind: 'document', id: 24 });
        expect(issueSource({ sourceDocumentId: null, gmailMessageId: 78 })).toEqual({ kind: 'message', id: 78 });
        expect(issueSource({ sourceDocumentId: null, gmailMessageId: null })).toEqual({ kind: 'unknown', id: null });
    });
    it('supports the exact backend stages, including customer emails', () => {
        expect(Object.keys(stageLabelKeys).sort()).toEqual([
            'DOWNLOAD',
            'EMAIL_DECISION',
            'EMAIL_DISCREPANCY',
            'EMAIL_RECEIVED',
            'EXTRACT',
            'FETCH_MESSAGE',
            'IDENTIFY',
        ]);
    });
    it('preserves attempt duration and locale-aware instant formats', () => {
        expect(formatIssueDuration(null)).toBe('—');
        expect(formatIssueDuration(456)).toBe('456 ms');
        expect(formatIssueDuration(2_000)).toBe('2 s');
        const formatted = formatIssueTimestamp('2026-10-09T10:25:00Z');
        expect(formatted.date).toBeTruthy();
        expect(formatted.time).toBeTruthy();
    });
});
