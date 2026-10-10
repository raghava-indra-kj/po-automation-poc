import type { ReactNode } from 'react';
import { Inbox } from 'lucide-react';
import { cn } from '@/ui/core/cn';

type EmptyStateProps = { title: string; description?: string; action?: ReactNode; className?: string };

/** A concise empty state that doesn't fill useful space with decorative content. */
export function EmptyState({ title, description, action, className }: EmptyStateProps) {
    return (
        <div className={cn('po-feedback-state', className)} role="status">
            <span className="po-feedback-state-icon" aria-hidden="true">
                <Inbox size={20} />
            </span>
            <h3 className="po-feedback-state-title">{title}</h3>
            {description && <p className="po-feedback-state-description">{description}</p>}
            {action && <div className="po-feedback-state-action">{action}</div>}
        </div>
    );
}
