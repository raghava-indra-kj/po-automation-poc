import { Avatar, Tooltip } from '@heroui/react';
import { Link } from 'react-router';

const AVATAR_COLORS = ['blue', 'teal', 'violet', 'rose', 'amber', 'emerald', 'slate'] as const;

/** Stable buyer colors and initials without inventing profile photos. */
export function BuyerIdentity({ name, subtitle, to }: { name: string; subtitle: string; to: string }) {
    const words = name.trim().split(/\s+/);
    const initials = words
        .slice(0, 2)
        .map((word) => word[0])
        .join('')
        .toUpperCase();
    const colorIndex = Array.from(name).reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % AVATAR_COLORS.length;
    const color = AVATAR_COLORS[colorIndex];
    return (
        <div className="po-list-buyer">
            <Avatar className={`po-list-avatar po-list-avatar--${color}`} aria-hidden="true">
                <Avatar.Fallback>{initials}</Avatar.Fallback>
            </Avatar>
            <div className="po-list-buyer-copy">
                <Tooltip delay={300}>
                    <Tooltip.Trigger<'a'>
                        render={(props) => <Link {...props} to={to} />}
                        className="po-list-name"
                        role="link"
                    >
                        {name}
                    </Tooltip.Trigger>
                    <Tooltip.Content className="po-list-text-tooltip">{name}</Tooltip.Content>
                </Tooltip>
                {subtitle && (
                    <span className="po-list-reference" title={subtitle}>
                        {subtitle}
                    </span>
                )}
            </div>
        </div>
    );
}
