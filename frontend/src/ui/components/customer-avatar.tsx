import { Avatar } from '@heroui/react';
import { FileText } from 'lucide-react';
import './customer-avatar.css';

const COLORS = ['blue', 'teal', 'violet', 'rose', 'amber', 'emerald', 'slate'] as const;

/** Keep customer identity consistent in lists and detail views. */
export function CustomerAvatar({ name }: { name: string }) {
    const customer = name.trim();
    const initials = customer
        .split(/\s+/)
        .slice(0, 2)
        .map((word) => word[0])
        .join('')
        .toUpperCase();
    const colorIndex = Array.from(customer).reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % COLORS.length;
    return (
        <Avatar className={`po-customer-avatar po-customer-avatar--${COLORS[colorIndex]}`} aria-hidden="true">
            <Avatar.Fallback>{initials || <FileText size={18} aria-hidden="true" />}</Avatar.Fallback>
        </Avatar>
    );
}
