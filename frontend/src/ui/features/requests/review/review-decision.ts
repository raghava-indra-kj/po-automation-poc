import type { ExtractedPO } from '@/infra/api/po-automation/contracts/common';

export type AcceptanceIssue = { path: string; kind: 'required' | 'positive' | 'atLeastOne' };

/** Client-side guidance mirrors known required fields; the backend is always authoritative on acceptance. */
export function acceptanceIssues(po: ExtractedPO): AcceptanceIssue[] {
    const issues: AcceptanceIssue[] = [];
    if (!po.poNumber?.trim()) issues.push({ path: 'poNumber', kind: 'required' });
    if (!po.poDate) issues.push({ path: 'poDate', kind: 'required' });
    if (!po.buyer.name?.trim()) issues.push({ path: 'buyer.name', kind: 'required' });
    if (!po.supplier.name?.trim()) issues.push({ path: 'supplier.name', kind: 'required' });
    if (po.items.length === 0) issues.push({ path: 'items', kind: 'atLeastOne' });
    po.items.forEach((item, index) => {
        if (!item.description?.trim()) issues.push({ path: `items[${index}].description`, kind: 'required' });
        // Everything an amount is calculated from must be on the line.
        if (!item.productCode?.trim()) issues.push({ path: `items[${index}].productCode`, kind: 'required' });
        if (!item.uom?.trim()) issues.push({ path: `items[${index}].uom`, kind: 'required' });
        if (item.unitPrice === null) issues.push({ path: `items[${index}].unitPrice`, kind: 'required' });
        if (item.taxRate === null) issues.push({ path: `items[${index}].taxRate`, kind: 'required' });
        if (item.quantity === null || !Number.isFinite(Number(item.quantity)) || Number(item.quantity) <= 0) {
            issues.push({ path: `items[${index}].quantity`, kind: 'positive' });
        }
    });
    return issues;
}

/** The backend trims the reason and enforces a maximum of 1000 characters. */
export function rejectionReasonIssue(reason: string): 'required' | 'tooLong' | null {
    const trimmed = reason.trim();
    if (!trimmed) return 'required';
    if (trimmed.length > 1000) return 'tooLong';
    return null;
}
