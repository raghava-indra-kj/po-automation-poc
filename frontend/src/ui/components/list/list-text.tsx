import { Tooltip } from '@heroui/react';

/** Keep truncated metadata readable on hover and keyboard focus. */
export function ListText({ text, className }: { text: string | null; className?: string }) {
    if (!text?.trim()) return <span className="po-list-muted">—</span>;
    return (
        <Tooltip delay={300}>
            <Tooltip.Trigger<'span'>
                render={(props) => <span {...props} />}
                role={undefined}
                tabIndex={0}
                className={`po-list-text ${className ?? ''}`}
            >
                {text}
            </Tooltip.Trigger>
            <Tooltip.Content className="po-list-text-tooltip">{text}</Tooltip.Content>
        </Tooltip>
    );
}
