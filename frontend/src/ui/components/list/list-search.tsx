import { Input } from '@heroui/react';
import { Search, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';

export function ListSearch({
    label,
    placeholder,
    value,
    onChange,
}: {
    label: string;
    placeholder: string;
    value: string;
    onChange: (value: string) => void;
}) {
    const { t } = useTranslation(commonNamespace);
    return (
        <div className="po-list-search">
            <Search size={17} aria-hidden="true" />
            <Input
                type="search"
                aria-label={label}
                placeholder={placeholder}
                value={value}
                maxLength={200}
                onChange={(event) => onChange(event.target.value)}
            />
            {value && (
                <button type="button" aria-label={t('lists.clearSearch')} onClick={() => onChange('')}>
                    <X size={14} aria-hidden="true" />
                </button>
            )}
        </div>
    );
}
