import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { ListSearch } from '@/ui/components/list/list-search';

export function OrdersToolbar({ search, onSearchChange }: { search: string; onSearchChange: (value: string) => void }) {
    const { t } = useTranslation(commonNamespace);
    return (
        <ListSearch
            label={t('orders.filters.search')}
            placeholder={t('orders.filters.searchPlaceholder')}
            value={search}
            onChange={onSearchChange}
        />
    );
}
