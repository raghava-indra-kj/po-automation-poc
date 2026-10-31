import type { ReactNode } from 'react';
import { Button, Tooltip } from '@heroui/react';

/** Icon-only row action for list tables; the label is its accessible name and its tooltip. */
export function ListIconButton({
    label,
    icon,
    onPress,
    tone = 'default',
}: {
    label: string;
    icon: ReactNode;
    onPress: () => void;
    tone?: 'default' | 'danger';
}) {
    return (
        <Tooltip delay={300}>
            <Button
                size="sm"
                variant="ghost"
                isIconOnly
                aria-label={label}
                className={`po-list-icon-button${tone === 'danger' ? ' is-danger' : ''}`}
                onPress={onPress}
            >
                {icon}
            </Button>
            <Tooltip.Content>{label}</Tooltip.Content>
        </Tooltip>
    );
}
