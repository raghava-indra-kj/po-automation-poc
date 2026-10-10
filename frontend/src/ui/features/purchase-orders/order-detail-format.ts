import { formatOrderAmount } from './orders-format';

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
export function formatOrderUnitPrice(price: string | null, currency: string | null): string {
    if (price === null) return '—';
    const fractionalDigits = price.split('.')[1]?.replace(/0+$/, '').length ?? 0;
    if (fractionalDigits <= 2) return formatOrderAmount(price, currency);

    const numeric = Number(price);
    if (!Number.isFinite(numeric) || Math.abs(numeric) > Number.MAX_SAFE_INTEGER) {
        return currency ? `${price} ${currency}` : price;
    }

    const digits = Math.min(4, fractionalDigits);
    if (currency) {
        try {
            return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
                style: 'currency',
                currency,
                minimumFractionDigits: digits,
                maximumFractionDigits: digits,
            }).format(numeric);
        } catch {
            return `${price} ${currency}`;
        }
    }
    return new Intl.NumberFormat(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(
        numeric,
    );
}
