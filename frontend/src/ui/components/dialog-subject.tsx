import { AlertTriangle } from 'lucide-react';
import type { ReactNode } from 'react';
import './dialog-subject.css';

/** What a dialog is about, set apart from the sentence so the reviewer sees the target first. */
export function DialogSubject({
    title,
    detail,
    leading,
    tone = 'neutral',
}: {
    title: string;
    detail?: string;
    leading?: ReactNode;
    /** `danger` marks the target of a destructive action. */
    tone?: 'neutral' | 'danger';
}) {
    return (
        <div className={`po-dialog-subject is-${tone}`}>
            {leading}
            <div className="po-dialog-subject-copy">
                <strong>{title}</strong>
                {detail && <small>{detail}</small>}
            </div>
        </div>
    );
}

/** A consequence the reader must not miss, such as what a reset removes. */
export function DialogWarning({ children }: { children: ReactNode }) {
    return (
        <p className="po-dialog-warning">
            <AlertTriangle size={16} aria-hidden="true" />
            <span>{children}</span>
        </p>
    );
}
