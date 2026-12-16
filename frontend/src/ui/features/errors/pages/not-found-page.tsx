import { ArrowLeft, SearchX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { FeaturePlaceholder } from '@/ui/layout/feature-placeholder';
import { PageContainer } from '@/ui/layout/page-container';
import { PageHeader } from '@/ui/layout/page-header';

export default function NotFoundPage() {
    const { t } = useTranslation(commonNamespace);

    return (
        <PageContainer>
            <PageHeader title={t('pages.notFound.title')} description={t('pages.notFound.description')} />
            <FeaturePlaceholder
                icon={SearchX}
                title={t('pages.notFound.placeholderTitle')}
                description={t('pages.notFound.placeholderDescription')}
            />
            <Link className="po-back-link" to="/requests">
                <ArrowLeft size={17} aria-hidden="true" />
                {t('navigation.backToRequests')}
            </Link>
        </PageContainer>
    );
}
