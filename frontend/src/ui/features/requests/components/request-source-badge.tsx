import { Chip } from '@heroui/react';
import { ContactRound, Mail, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DocumentSource } from '@/infra/api/po-automation/contracts/common';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { DocumentFileIcon } from '@/ui/components/document-file-icon';

export function RequestSourceBadge({ source, filename }: { source: DocumentSource; filename?: string | null }) {
    const { t } = useTranslation(commonNamespace);
    const Icon = source === 'EMAIL' ? Mail : source === 'CONTACT_FORM' ? ContactRound : Upload;
    return (
        <Chip
            variant="soft"
            color={source === 'UPLOAD' ? 'default' : 'accent'}
            size="sm"
            className="po-request-source-badge"
            title={filename ?? undefined}
        >
            {filename ? <DocumentFileIcon filename={filename} size={13} colored /> : <Icon size={13} aria-hidden="true" />}
            {t(source === 'EMAIL' ? 'sources.email' : source === 'CONTACT_FORM' ? 'sources.contact' : 'sources.upload')}
        </Chip>
    );
}
