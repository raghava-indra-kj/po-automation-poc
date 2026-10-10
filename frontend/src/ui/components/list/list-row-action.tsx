import { Tooltip } from '@heroui/react';
import { Eye, FilePenLine } from 'lucide-react';
import { Link } from 'react-router';

export function ListRowAction({ to, label, review = false }: { to: string; label: string; review?: boolean }) {
    const Icon = review ? FilePenLine : Eye;
    return (
        <Tooltip>
            <Tooltip.Trigger<'a'>
                render={(props) => <Link {...props} to={to} />}
                className={`po-list-row-action ${review ? 'is-review' : ''}`}
                role="link"
                aria-label={label}
            >
                <Icon size={18} aria-hidden="true" />
                <span>{label}</span>
            </Tooltip.Trigger>
            <Tooltip.Content>{label}</Tooltip.Content>
        </Tooltip>
    );
}
