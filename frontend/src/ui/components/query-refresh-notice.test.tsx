import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import translations from '../../../public/locales/en/common.json';
import { QueryRefreshNotice } from './query-refresh-notice';

const i18n = i18next.createInstance();

beforeAll(async () => {
    await i18n.init({
        lng: 'en',
        fallbackLng: 'en',
        defaultNS: 'common',
        resources: { en: { common: translations } },
        interpolation: { escapeValue: false },
    });
});

describe('non-blocking background refresh notice', () => {
    it('explains that existing data is preserved and offers a working retry action', async () => {
        const retry = vi.fn();
        render(
            <I18nextProvider i18n={i18n}>
                <QueryRefreshNotice onRetry={retry} />
            </I18nextProvider>,
        );
        expect(screen.getByRole('alert')).toHaveTextContent('Previously loaded data is still shown');
        await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
        expect(retry).toHaveBeenCalledOnce();
    });
});
