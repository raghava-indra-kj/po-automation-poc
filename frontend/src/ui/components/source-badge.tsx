import { ContactRound, Upload } from 'lucide-react';
import { SiGmail } from 'react-icons/si';
import { useTranslation } from 'react-i18next';
import type { DocumentSource } from '@/infra/api/po-automation/contracts/common';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { cn } from '@/ui/core/cn';

type SourceBadgeProps = { source: DocumentSource; className?: string };

/** A compact, recognizable source marker, without making ordinary metadata a large chip. */
export function SourceBadge({ source, className }: SourceBadgeProps) {
    const { t } = useTranslation(commonNamespace);
    return (
        <span className={cn('po-source-badge', className)}>
            {source === 'GMAIL' ? (
                <SiGmail className="po-source-gmail-icon" aria-hidden="true" />
            ) : source === 'CONTACT_FORM' ? (
                <ContactRound size={16} aria-hidden="true" />
            ) : (
                <Upload size={16} aria-hidden="true" />
            )}
            <span>
                {source === 'GMAIL'
                    ? t('sources.gmail')
                    : source === 'CONTACT_FORM'
                      ? t('sources.contact')
                      : t('sources.upload')}
            </span>
        </span>
    );
}
