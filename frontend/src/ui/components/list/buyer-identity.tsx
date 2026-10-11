import { Tooltip } from '@heroui/react';
import { Link } from 'react-router';
import { CustomerAvatar } from '../customer-avatar';

/** Stable buyer colors and initials without inventing profile photos. */
export function BuyerIdentity({ name, subtitle, to }: { name: string; subtitle: string; to: string }) {
    return (
        <div className="po-list-buyer">
            <CustomerAvatar name={name} />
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
