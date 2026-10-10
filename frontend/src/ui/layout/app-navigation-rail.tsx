import { NavLink } from 'react-router';
import { Tooltip } from '@heroui/react';
import { useTranslation } from 'react-i18next';
import { commonNamespace } from '@/infra/i18n/namespaces';
import { cn } from '@/ui/core/cn';
import { primaryNavigation } from './navigation';

export function AppNavigationRail() {
    const { t } = useTranslation(commonNamespace);

    return (
        <nav className="po-navigation-rail" aria-label={t('navigation.primary')}>
            {primaryNavigation.map(({ to, titleKey, icon: Icon, tone }) => (
                <Tooltip key={to} delay={250} closeDelay={0}>
                    <Tooltip.Trigger<'a'>
                        render={({ className, ...props }) => (
                            <NavLink
                                {...props}
                                to={to}
                                role="link"
                                className={({ isActive }) =>
                                    cn(className, 'po-rail-link', `po-rail-link--${tone}`, isActive && 'is-active')
                                }
                            />
                        )}
                        aria-label={t(titleKey)}
                    >
                        <span className="po-rail-icon">
                            <Icon size={22} strokeWidth={1.7} aria-hidden="true" />
                        </span>
                        <span className="po-rail-label">{t(`navigation.rail.${tone}`)}</span>
                    </Tooltip.Trigger>
                    <Tooltip.Content placement="right" offset={8} className="po-shell-tooltip">
                        {t(titleKey)}
                    </Tooltip.Content>
                </Tooltip>
            ))}
        </nav>
    );
}
