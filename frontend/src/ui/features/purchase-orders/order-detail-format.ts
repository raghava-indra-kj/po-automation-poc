import { formatINRAmount } from '@/core/formatting/currency';

/** Display quantities up to their persisted three-decimal precision, never derive them from amounts. */
export function formatOrderQuantity(quantity: string | null): string {
    if (quantity === null) return '—';
    const numeric = Number(quantity);
    if (!Number.isFinite(numeric) || Math.abs(numeric) > Number.MAX_SAFE_INTEGER) return quantity;
    return new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 }).format(numeric);
}

/** The API uses percentage points (18 means 18%), not a fraction (0.18). */
export function formatOrderTaxRate(rate: string | null): string {
    if (rate === null) return '—';
    const numeric = Number(rate);
    if (!Number.isFinite(numeric)) return `${rate}%`;
    return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 4 }).format(numeric)}%`;
}

/** Unit price may contain up to four meaningful decimal places, unlike order totals. */
export function formatOrderUnitPrice(price: string | null): string {
    return formatINRAmount(price, 4);
}
