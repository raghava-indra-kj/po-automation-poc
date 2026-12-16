import type { ReactNode } from 'react';
import { cn } from '@/ui/core/cn';

type DetailFieldProps = { label: string; value?: ReactNode; className?: string };

/** Display-only fallback; null stays null in the validated API contract and business state. */
export function DetailField({ label, value, className }: DetailFieldProps) {
    return (
        <div className={cn('po-detail-field', className)}>
            <span className="po-detail-field-label">{label}</span>
            <span className="po-detail-field-value">{value ?? '—'}</span>
        </div>
    );
}
