import type { ExtractedPO } from '@/infra/api/po-automation/contracts/common';
import type { RequestDetails } from '@/infra/api/po-automation/contracts/requests';
import { acceptanceIssues } from './review-decision';
import { poValueAtPath } from './review-draft';

export type ReviewWarning = RequestDetails['extractionWarnings'][number];
export type WarningTarget = { path: string; revision: number };

/** Keep server diagnostics, but evaluate required information against the current draft. */
export function activeReviewWarnings(
    saved: ExtractedPO,
    draft: ExtractedPO,
    warnings: ReviewWarning[],
): ReviewWarning[] {
    const active: ReviewWarning[] = [];
    for (const warning of warnings) {
        let field = warning.field;
        const itemPath = /^items\[(\d+)\](\..+)$/.exec(field);
        if (itemPath) {
            // Server paths use saved indexes; line numbers retain identity after rows are removed or reordered.
            const savedItem = saved.items[Number(itemPath[1])];
            const index = savedItem ? draft.items.findIndex((item) => item.lineNumber === savedItem.lineNumber) : -1;
            if (index < 0) continue;
            field = `items[${index}]${itemPath[2]}`;
        }
        const value = poValueAtPath(draft, field);
        if (warning.code === 'missing_required' && typeof value === 'string' && value.trim()) continue;
        if (warning.code === 'missing_items' && draft.items.length > 0) continue;
        if (
            warning.code === 'invalid_quantity' &&
            typeof value === 'string' &&
            Number.isFinite(Number(value)) &&
            Number(value) > 0
        )
            continue;
        // Totals and other advisory diagnostics remain until the server reevaluates them on save.
        active.push({ ...warning, field });
    }
    for (const issue of acceptanceIssues(draft)) {
        if (active.some((warning) => warning.field === issue.path)) continue;
        active.push({
            code:
                issue.kind === 'positive'
                    ? 'invalid_quantity'
                    : issue.kind === 'atLeastOne'
                      ? 'missing_items'
                      : 'missing_required',
            field: issue.path,
            message:
                issue.kind === 'positive'
                    ? 'A positive quantity is required.'
                    : issue.kind === 'atLeastOne'
                      ? 'No order line items were extracted.'
                      : 'Required information is missing.',
        });
    }
    return active;
}
