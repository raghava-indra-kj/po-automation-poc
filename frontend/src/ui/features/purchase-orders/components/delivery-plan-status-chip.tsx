import { Chip } from '@heroui/react';
import { useTranslation } from 'react-i18next';
import type { OrderDeliveryPlanSummary } from '@/infra/api/po-automation/contracts/orders';
import { commonNamespace } from '@/infra/i18n/namespaces';

export function DeliveryPlanStatusChip({
    plan,
    withContext = false,
}: {
    plan: OrderDeliveryPlanSummary | null;
    withContext?: boolean;
}) {
    const { t } = useTranslation(commonNamespace);
    const label = !plan
        ? t('deliveryPlanning.status.notPlanned')
        : plan.status === 'DRAFT'
          ? t('deliveryPlanning.status.draft')
          : withContext
            ? t('deliveryPlanning.confirmed')
            : plan.deliveryCount > 1
              ? t('deliveryPlanning.status.multiple', { count: plan.deliveryCount })
              : t('deliveryPlanning.status.single');

    return (
        <Chip
            color={!plan ? 'default' : plan.status === 'DRAFT' ? 'warning' : 'success'}
            variant="soft"
            size="sm"
            className="po-status-chip"
        >
            {withContext ? t('deliveryPlanning.status.withContext', { status: label }) : label}
        </Chip>
    );
}
