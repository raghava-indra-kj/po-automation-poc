import { Avatar } from '@heroui/react';
import { FileText } from 'lucide-react';
import { cn } from '@/ui/core/cn';
import { getEntityInitials } from './entity-initials';

type EntityAvatarProps = { name?: string | null; size?: 'sm' | 'md' | 'lg'; className?: string };

/** HeroUI Avatar with a stable accent gradient, or a document icon before identity is extracted. */
export function EntityAvatar({ name, size = 'md', className }: EntityAvatarProps) {
    const initials = getEntityInitials(name);

    return (
        <span className={cn('po-entity-avatar-frame', className)} role="img" aria-label={name?.trim() || 'Document'}>
            <Avatar size={size} color="accent" variant="soft" className="po-entity-avatar">
                <Avatar.Fallback className="po-entity-avatar-fallback">
                    {initials ?? <FileText size={19} aria-hidden="true" />}
                </Avatar.Fallback>
            </Avatar>
        </span>
    );
}
