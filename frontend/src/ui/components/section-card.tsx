import { Card } from '@heroui/react';
import type { PropsWithChildren, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/ui/core/cn';

type SectionTone = 'accent' | 'success' | 'warning' | 'danger' | 'neutral';
type SectionProps = PropsWithChildren<{ className?: string }>;
type HeaderProps = {
    title: string;
    description?: string;
    icon?: LucideIcon;
    tone?: SectionTone;
    actions?: ReactNode;
    className?: string;
};

/** The root provides the surface, never padding; each structured section owns its spacing. */
function SectionCardRoot({ children, className }: SectionProps) {
    return (
        <Card variant="transparent" className={cn('po-section-card', className)}>
            {children}
        </Card>
    );
}

function SectionCardHeader({ title, description, icon: Icon, tone = 'accent', actions, className }: HeaderProps) {
    return (
        <Card.Header className={cn('po-section-card-header', `po-section-card-header--${tone}`, className)}>
            <div className="po-section-card-heading">
                {Icon && (
                    <span className="po-section-card-icon" aria-hidden="true">
                        <Icon size={18} strokeWidth={1.9} />
                    </span>
                )}
                <div className="po-section-card-heading-text">
                    <Card.Title className="po-section-card-title">{title}</Card.Title>
                    {description && (
                        <Card.Description className="po-section-card-description">{description}</Card.Description>
                    )}
                </div>
            </div>
            {actions && <div className="po-section-card-actions">{actions}</div>}
        </Card.Header>
    );
}

function SectionCardBody({ children, className }: SectionProps) {
    return <Card.Content className={cn('po-section-card-body', className)}>{children}</Card.Content>;
}

function SectionCardFooter({ children, className }: SectionProps) {
    return <Card.Footer className={cn('po-section-card-footer', className)}>{children}</Card.Footer>;
}

/** Composable section card with full-width boundaries and independently padded regions. */
export const SectionCard = Object.assign(SectionCardRoot, {
    Header: SectionCardHeader,
    Body: SectionCardBody,
    Footer: SectionCardFooter,
});
