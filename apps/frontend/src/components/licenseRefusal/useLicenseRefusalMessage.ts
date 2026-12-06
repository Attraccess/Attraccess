import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { LicenseRefusal } from '../../utils/apiError';
import { useCanManageSettings } from './useCanManageSettings';
import en from './translations/en.json';
import de from './translations/de.json';

/** Where users with `system.settings.manage` add and check the license keys. */
export const LICENSE_SETTINGS_PATH = '/settings/general';

export interface LicenseRefusalMessage {
  title: string;
  /** The cause and what to do next: the settings for those who may change them, otherwise an administrator. */
  description: string;
  /** Only for users who may change the license settings. */
  settingsLink?: { label: string; href: string };
}

/** The translated message of a license refusal, for toasts and inline errors. Never suggests trying again. */
export function useLicenseRefusalMessage(refusal: LicenseRefusal): LicenseRefusalMessage {
  const { t, tExists, language } = useTranslations({ en, de });
  const canManageSettings = useCanManageSettings();

  const limitName = (name: string) => (tExists(`limits.${name}`) ? t(`limits.${name}`) : name);
  const list = (items: string[], fallback: string) =>
    items.length > 0 ? new Intl.ListFormat(language, { type: 'conjunction' }).format(items) : t(fallback);
  const modules = list(refusal.modules, 'unknownModule');
  const limits = list(refusal.usageLimits.map(limitName), 'unknownLimit');

  return {
    title: t('title'),
    description: t(`${refusal.code}.${canManageSettings ? 'admin' : 'other'}`, { modules, limits }),
    ...(canManageSettings ? { settingsLink: { label: t('openSettings'), href: LICENSE_SETTINGS_PATH } } : {}),
  };
}
