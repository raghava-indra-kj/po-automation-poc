import { useState } from 'react';
import { Button, Spinner } from '@heroui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
    getModelSettings,
    saveModel,
    testModel,
    type ModelChoice,
    type ModelSettings,
} from '@/infra/api/po-automation/settings';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { ErrorState } from '@/ui/components/error-state';
import { getSafeErrorMessage } from '@/ui/components/get-safe-error-message';
import { ListPage } from '@/ui/components/list/list-page';
import { poQueryKeys } from '@/ui/query/po-query-keys';
import './settings.css';

function ModelForm({ settings }: { settings: ModelSettings }) {
    const { t } = useTranslation(commonNamespace);
    const queryClient = useQueryClient();
    const [choice, setChoice] = useState<ModelChoice>(settings.selected);
    const [notice, setNotice] = useState('');
    const testing = useMutation({ mutationFn: testModel, onSuccess: () => setNotice(t('settings.testSuccess')) });
    const saving = useMutation({
        mutationFn: saveModel,
        onSuccess: (updated) => {
            queryClient.setQueryData(poQueryKeys.settings.aiModel, updated);
            setNotice(t('settings.saved'));
        },
    });
    const busy = testing.isPending || saving.isPending;
    const error = saving.error || testing.error;
    function change(next: ModelChoice) {
        setChoice(next);
        setNotice('');
        testing.reset();
        saving.reset();
    }
    return (
        <section className="po-settings-card" aria-labelledby="ai-model-heading">
            <h2 id="ai-model-heading">{t('settings.aiModel')}</h2>
            <p className="po-settings-description">{t('settings.description')}</p>
            <fieldset
                disabled={busy || !settings.canTest}
                className="po-settings-models"
                aria-label={t('settings.aiModel')}
            >
                {settings.models.map((model) => (
                    <label
                        key={model.key}
                        className={'po-settings-model' + (choice === model.key ? ' is-selected' : '')}
                    >
                        <input
                            type="radio"
                            name="ai-model"
                            value={model.key}
                            checked={choice === model.key}
                            onChange={() => change(model.key)}
                        />
                        <span className="po-settings-model-name">{model.name}</span>
                        {settings.selected === model.key && (
                            <span className="po-settings-current">{t('settings.selected')}</span>
                        )}
                    </label>
                ))}
            </fieldset>
            {!settings.canTest && (
                <p className="po-settings-feedback" role="status">
                    {t('settings.unavailable')}
                </p>
            )}
            {notice && (
                <p className="po-settings-feedback is-success" role="status">
                    {notice}
                </p>
            )}
            {error && (
                <p className="po-settings-feedback is-error" role="alert">
                    {getSafeErrorMessage(error) || t('settings.testFailed')}
                </p>
            )}
            <div className="po-settings-actions">
                <Button
                    variant="secondary"
                    isDisabled={busy || !settings.canTest}
                    isPending={testing.isPending}
                    onPress={() => {
                        setNotice('');
                        saving.reset();
                        testing.mutate(choice);
                    }}
                >
                    {t(testing.isPending ? 'settings.testing' : 'settings.test')}
                </Button>
                <Button
                    variant="primary"
                    isDisabled={busy || !settings.canTest || choice === settings.selected}
                    isPending={saving.isPending}
                    onPress={() => {
                        setNotice('');
                        testing.reset();
                        saving.mutate(choice);
                    }}
                >
                    {t(saving.isPending ? 'settings.saving' : 'settings.save')}
                </Button>
            </div>
        </section>
    );
}

export default function SettingsPage() {
    const { t } = useTranslation(commonNamespace);
    const settings = useQuery({ queryKey: poQueryKeys.settings.aiModel, queryFn: getModelSettings });
    return (
        <ListPage title={t('pages.settings.title')} description={t('pages.settings.description')}>
            {settings.isPending ? (
                <div className="po-settings-loading">
                    <Spinner size="lg" aria-label={t('settings.aiModel')} />
                </div>
            ) : settings.isError ? (
                <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />
            ) : (
                <ModelForm settings={settings.data} />
            )}
        </ListPage>
    );
}
