import { formatINRParts } from '@/core/formatting/currency';

/** A money total: rupees at full size, then the paise smaller and muted. Paise always show two digits. */
export function Money({ value }: { value: string | null }) {
    const parts = value === null ? null : formatINRParts(value);
    if (!parts) return <>{value ?? '—'}</>;
    return (
        <span className="po-money">
            {parts.rupees}
            <span className="po-money-paise">.{parts.paise}</span>
        </span>
    );
}
