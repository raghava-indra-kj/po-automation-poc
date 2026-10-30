import { formatDate, formatTime } from '@/core/date-time/format';
import type { ProcessingIssue } from '@/infra/api/po-automation/contracts/processing';
import type { ProcessingStage } from '@/infra/api/po-automation/contracts/common';

export const stageLabelKeys: Record<
    ProcessingStage,
    `processing.stages.${'fetchMessage' | 'download' | 'identify' | 'extract' | 'emailReceived' | 'emailDiscrepancy' | 'emailDecision'}`
> = {
    FETCH_MESSAGE: 'processing.stages.fetchMessage',
    DOWNLOAD: 'processing.stages.download',
    IDENTIFY: 'processing.stages.identify',
    EXTRACT: 'processing.stages.extract',
    EMAIL_RECEIVED: 'processing.stages.emailReceived',
    EMAIL_DISCREPANCY: 'processing.stages.emailDiscrepancy',
    EMAIL_DECISION: 'processing.stages.emailDecision',
};

/** The API only returns internal document/message record IDs; never infer an email address or filename. */
export function issueSource(issue: Pick<ProcessingIssue, 'sourceDocumentId' | 'gmailMessageId'>): {
    kind: 'document' | 'message' | 'unknown';
    id: number | null;
} {
    if (issue.sourceDocumentId !== null) return { kind: 'document', id: issue.sourceDocumentId };
    if (issue.gmailMessageId !== null) return { kind: 'message', id: issue.gmailMessageId };
    return { kind: 'unknown', id: null };
}

/** Backend datetimes are timezone-aware ISO strings, displayed in the viewer's local timezone. */
export function formatIssueTimestamp(value: string): { date: string; time: string } {
    const date = new Date(value);
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    return { date: formatDate(date, { timeZone }), time: formatTime(date, { timeZone }) };
}

export function formatIssueDuration(durationMs: number | null): string {
    if (durationMs === null) return '—';
    if (durationMs < 1_000) return `${durationMs} ms`;
    return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(durationMs / 1_000)} s`;
}
