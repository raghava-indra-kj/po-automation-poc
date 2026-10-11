import { Chip } from '@heroui/react';
import type { LucideIcon } from 'lucide-react';
import { AlertCircle, CheckCircle2, Clock3, LoaderCircle, RotateCcw, XCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';
import type { ProcessingStatus, RequestStatus } from '@/infra/api/po-automation/contracts/common';
import { cn } from '@/ui/core/cn';

type StatusValue = RequestStatus | ProcessingStatus | 'CONNECTED' | 'DISCONNECTED' | 'REAUTH_REQUIRED';

type StatusLabelKey =
    | 'statuses.processing'
    | 'statuses.pendingReview'
    | 'statuses.accepted'
    | 'statuses.rejected'
    | 'statuses.failed'
    | 'statuses.pending'
    | 'statuses.running'
    | 'statuses.retryWait'
    | 'statuses.succeeded'
    | 'statuses.connected'
    | 'statuses.disconnected'
    | 'statuses.reauthRequired';

type StatusInfo = {
    label: StatusLabelKey;
    color: 'default' | 'accent' | 'success' | 'warning' | 'danger';
    icon: LucideIcon;
};

const statusInfo: Record<StatusValue, StatusInfo> = {
    PROCESSING: { label: 'statuses.processing', color: 'accent', icon: LoaderCircle },
    PENDING_REVIEW: { label: 'statuses.pendingReview', color: 'warning', icon: Clock3 },
    ACCEPTED: { label: 'statuses.accepted', color: 'success', icon: CheckCircle2 },
    REJECTED: { label: 'statuses.rejected', color: 'default', icon: XCircle },
    FAILED: { label: 'statuses.failed', color: 'danger', icon: AlertCircle },
    PENDING: { label: 'statuses.pending', color: 'default', icon: Clock3 },
    RUNNING: { label: 'statuses.running', color: 'accent', icon: LoaderCircle },
    RETRY_WAIT: { label: 'statuses.retryWait', color: 'warning', icon: RotateCcw },
    SUCCEEDED: { label: 'statuses.succeeded', color: 'success', icon: CheckCircle2 },
    CONNECTED: { label: 'statuses.connected', color: 'success', icon: CheckCircle2 },
    DISCONNECTED: { label: 'statuses.disconnected', color: 'default', icon: XCircle },
    REAUTH_REQUIRED: { label: 'statuses.reauthRequired', color: 'warning', icon: AlertCircle },
};

/** Uses HeroUI v3 soft Chip and a real backend status, never a fabricated progress percentage. */
export function StatusChip({ status, className }: { status: StatusValue; className?: string }) {
    const { t } = useTranslation(commonNamespace);
    const info = statusInfo[status];
    const Icon = info.icon;

    return (
        <Chip color={info.color} variant="soft" size="sm" className={cn('po-status-chip', className)}>
            <Icon
                size={13}
                aria-hidden="true"
                className={status === 'PROCESSING' || status === 'RUNNING' ? 'po-status-chip-spinner' : undefined}
            />
            {t(info.label)}
        </Chip>
    );
}
