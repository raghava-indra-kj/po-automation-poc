import { z } from 'zod';
import type { ExtractedPO, POItem } from '@/infra/api/po-automation/contracts/common';
import { trimDecimal } from '@/core/formatting/decimal';
import { reviewPatchSchema, type ReviewPatch } from '@/infra/api/po-automation/contracts/requests';

/** Drafts are copied instead of sharing the query-cache object with form state. */
export function clonePO(po: ExtractedPO): ExtractedPO {
    return {
        ...po,
        buyer: { ...po.buyer },
        supplier: { ...po.supplier },
        billTo: { ...po.billTo },
        shipTo: { ...po.shipTo },
        totals: Object.fromEntries(
            Object.entries(po.totals).map(([key, value]) => [key, trimDecimal(value)]),
        ) as ExtractedPO['totals'],
        items: po.items.map((item) => ({
            ...item,
            quantity: trimDecimal(item.quantity),
            unitPrice: trimDecimal(item.unitPrice),
            taxRate: trimDecimal(item.taxRate),
            lineAmount: trimDecimal(item.lineAmount),
        })),
    };
}

/** A stable comparison is safe here because controlled editors preserve the fixed schema's field order. */
export function isReviewDirty(saved: ExtractedPO | null, draft: ExtractedPO | null): boolean {
    return saved !== null && draft !== null && JSON.stringify(saved) !== JSON.stringify(draft);
}

function different(left: unknown, right: unknown): boolean {
    return JSON.stringify(left) !== JSON.stringify(right);
}

/**
 * Header patches include only changed values. Item changes are always the complete replacement list:
 * the backend DELETEs and reinserts every draft item when `items` is present in PATCH.
 */
export function buildReviewPatch(saved: ExtractedPO, draft: ExtractedPO): ReviewPatch {
    const patch: Record<string, unknown> = {};
    for (const key of [
        'poNumber',
        'poDate',
        'requestedDeliveryDate',
        'deliveryInstructions',
        'paymentTerms',
        'notes',
    ] as const) {
        if (different(saved[key], draft[key])) patch[key] = draft[key];
    }
    for (const key of ['buyer', 'supplier', 'billTo', 'shipTo'] as const) {
        const differences: Record<string, unknown> = {};
        for (const field of Object.keys(draft[key])) {
            const originalValue = (saved[key] as Record<string, unknown>)[field];
            const editedValue = (draft[key] as Record<string, unknown>)[field];
            if (different(originalValue, editedValue)) differences[field] = editedValue;
        }
        if (Object.keys(differences).length > 0) patch[key] = differences;
    }
    if (different(saved.items, draft.items)) {
        // The server calculates line amounts and totals, so they are never sent.
        patch.items = draft.items.map(({ lineAmount: _calculated, ...item }) => item);
    }
    return reviewPatchSchema.parse(patch);
}

/** Validate just the mutable wire payload, returning field-path errors for the review form. */
export function validateReviewPatch(
    saved: ExtractedPO,
    draft: ExtractedPO,
): { success: true; patch: ReviewPatch } | { success: false; errors: Record<string, string> } {
    try {
        return { success: true, patch: buildReviewPatch(saved, draft) };
    } catch (error: unknown) {
        if (!(error instanceof z.ZodError)) throw error;
        const errors: Record<string, string> = {};
        for (const issue of error.issues) {
            const path = issue.path
                .map((segment, index) =>
                    typeof segment === 'number' ? `[${segment}]` : `${index === 0 ? '' : '.'}${String(segment)}`,
                )
                .join('')
                .replace(/\]\.([^.]+)/g, '].$1');
            if (!(path in errors)) {
                errors[path] =
                    issue.code === 'too_big'
                        ? `too_long:${String(issue.maximum)}`
                        : issue.code === 'custom'
                          ? issue.message
                          : path === 'poDate' || path === 'requestedDeliveryDate'
                            ? 'invalid_date'
                            : 'invalid_number';
            }
        }
        return { success: false, errors };
    }
}

export function newReviewItem(items: POItem[]): POItem {
    return {
        lineNumber: Math.max(0, ...items.map((item) => item.lineNumber)) + 1,
        notes: null,
        productCode: null,
        description: null,
        hsnCode: null,
        quantity: null,
        uom: null,
        unitPrice: null,
        taxRate: null,
        lineAmount: null,
    };
}

/** Server warning field paths match the fixed wire schema, for example items[0].quantity. */
export function poValueAtPath(po: ExtractedPO, path: string): unknown {
    const parts = path.replace(/\[(\d+)\]/g, '.$1').split('.');
    let value: unknown = po;
    for (const part of parts) {
        if (!value || typeof value !== 'object') return undefined;
        value = (value as Record<string, unknown>)[part];
    }
    return value;
}

/** Use only ISO dates and true backend-serializable decimal strings; blank inputs mean null. */
export function nullableInput(value: string): string | null {
    return value === '' ? null : value;
}
