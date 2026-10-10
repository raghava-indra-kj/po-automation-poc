import { Avatar } from '@heroui/react';
import { Link } from 'react-router';

/** Stable buyer colors and initials without inventing profile photos. */
export function BuyerIdentity({ name, subtitle, to }: { name: string; subtitle: string; to: string }) {
    const words = name.trim().split(/\s+/);
    const initials = words
        .slice(0, 2)
        .map((word) => word[0])
        .join('')
        .toUpperCase();
    const color = Array.from(name).reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % 5;
    return (
        <div className="po-list-buyer">
            <Avatar className={`po-list-avatar po-list-avatar--${color}`} aria-hidden="true">
                <Avatar.Fallback>{initials}</Avatar.Fallback>
            </Avatar>
            <div className="po-list-buyer-copy">
                <Link className="po-list-name" to={to}>
                    {name}
                </Link>
                {subtitle && (
                    <span className="po-list-reference" title={subtitle}>
                        {subtitle}
                    </span>
                )}
            </div>
        </div>
    );
}
