import { type ReactNode, useId } from 'react';
import { ChevronDown, type LucideIcon } from 'lucide-react';

/** Flat disclosure sections keep fields mounted so collapsing never discards edits. */
export function ReviewSection({
    title,
    icon: Icon,
    collapsed,
    onToggle,
    children,
}: {
    title: string;
    icon: LucideIcon;
    collapsed: boolean;
    onToggle: () => void;
    children: ReactNode;
}) {
    const id = useId();
    return (
        <section className="po-review-section">
            <h3 className="po-review-section-heading">
                <button
                    id={`${id}-heading`}
                    type="button"
                    aria-expanded={!collapsed}
                    aria-controls={`${id}-body`}
                    onClick={onToggle}
                >
                    <Icon size={17} aria-hidden="true" />
                    <span>{title}</span>
                    <ChevronDown size={16} className={collapsed ? 'is-collapsed' : undefined} aria-hidden="true" />
                </button>
            </h3>
            <div
                id={`${id}-body`}
                className="po-review-section-body"
                role="region"
                aria-labelledby={`${id}-heading`}
                hidden={collapsed}
            >
                {children}
            </div>
        </section>
    );
}
