import { Button } from '@heroui/react';
import { Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';

export function NewPurchaseOrderButton({ onPress }: { onPress: () => void }) {
    const { t } = useTranslation(commonNamespace);
    return (
        <Button size="sm" variant="primary" className="po-list-new-order" onPress={onPress}>
            <Plus size={16} aria-hidden="true" /> {t('requests.upload.trigger')}
        </Button>
    );
}
