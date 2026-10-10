import { Chip } from '@heroui/react';
import { Mail, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DocumentSource } from '@/infra/api/po-automation/contracts/common';
import { commonNamespace } from '@/infra/i18n/namespaces';

export function RequestSourceBadge({ source }: { source: DocumentSource }) {
    const { t } = useTranslation(commonNamespace);
    const Icon = source === 'GMAIL' ? Mail : Upload;
    return (
        <Chip
            variant="soft"
            color={source === 'GMAIL' ? 'accent' : 'default'}
            size="sm"
            className="po-request-source-badge"
        >
            <Icon size={13} aria-hidden="true" />
            {t(source === 'GMAIL' ? 'sources.mail' : 'sources.upload')}
        </Chip>
    );
}
