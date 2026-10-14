import { useEffect, useRef, useState } from 'react';
import { Button, Spinner, Toast } from '@heroui/react';
import { RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';

/** Demonstrates the ERP interaction without transmitting or persisting order data. */
export function OrderErpSyncButton({ list = false }: { list?: boolean }) {
    const { t } = useTranslation(commonNamespace);
    const timer = useRef<number | null>(null);
    const [syncing, setSyncing] = useState(false);
    const [feedback] = useState(() => new Toast.Queue({ maxVisibleToasts: 1 }));

    useEffect(
        () => () => {
            if (timer.current !== null) window.clearTimeout(timer.current);
            feedback.clear();
        },
        [feedback],
    );

    function simulateSync() {
        if (timer.current !== null) return;
        feedback.clear();
        setSyncing(true);
        timer.current = window.setTimeout(() => {
            timer.current = null;
            setSyncing(false);
            feedback.add(
                {
                    title: t('orders.erpSync.complete'),
                    variant: 'success',
                },
                { timeout: 4000 },
            );
        }, 1000);
    }

    const label = t(syncing ? 'orders.erpSync.syncing' : 'orders.erpSync.label');
    return (
        <>
            <Button
                size="sm"
                variant="secondary"
                className={list ? 'po-list-new-order' : undefined}
                aria-label={label}
                aria-busy={syncing}
                isPending={syncing}
                isDisabled={syncing}
                onPress={simulateSync}
            >
                {syncing ? <Spinner size="sm" /> : <RefreshCw size={16} aria-hidden="true" />}
                <span className="po-order-erp-sync-label">{label}</span>
            </Button>
            <Toast.Provider queue={feedback} placement="bottom end" />
        </>
    );
}
