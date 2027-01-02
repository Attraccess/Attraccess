import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { LicenseRefusal } from '../../utils/apiError';
import { useCanManageSettings } from './useCanManageSettings';
import { useModuleName } from './useModuleName';
import { isSwitchedOff } from './isSwitchedOff';
import en from './translations/en.json';
import de from './translations/de.json';

/** Where users with `system.settings.manage` add and check the license keys. */
export const LICENSE_SETTINGS_PATH = '/settings/license';

export interface LicenseRefusalMessage {
  title: string;
  /** The cause and what to do next: the settings for those who may change them, otherwise an administrator. */
  description: string;
  /** Only for users who may change the license settings. */
  settingsLink?: { label: string; href: string };
}

/**
 * Where the message is shown: `action` (the default) for a refused request, in a toast or an inline error; `page` for a
 * page or section that is not available, which names the modules by their display names.
 */
export type LicenseRefusalContext = 'action' | 'page';

/** The translated message of a license refusal, for toasts, inline errors and pages. Never suggests trying again. */
export function useLicenseRefusalMessage(
  refusal: LicenseRefusal,
  context: LicenseRefusalContext = 'action',
): LicenseRefusalMessage {
  const { t, tExists, language } = useTranslations({ en, de });
  const canManageSettings = useCanManageSettings();
  const moduleName = useModuleName();

  const nameOf = (group: string) => (name: string) => (tExists(`${group}.${name}`) ? t(`${group}.${name}`) : name);
  const list = (items: string[], fallback: string) =>
    items.length > 0 ? new Intl.ListFormat(language, { type: 'conjunction' }).format(items) : t(fallback);
  const asPage = context === 'page' && tExists(`page.${refusal.code}.other`);
  // A switch has a name in the settings, and the license is not what blocks the action.
  const named = asPage || isSwitchedOff(refusal);
  const modules = list(
    named ? refusal.modules.map(moduleName) : refusal.modules,
    // The text of a switched-off module quotes its name.
    isSwitchedOff(refusal) ? 'unknownModuleName' : 'unknownModule',
  );
  const limits = list(refusal.usageLimits.map(nameOf('limits')), 'unknownLimit');
  const prefix = asPage ? 'page.' : '';

  return {
    title: named ? t(`page.title.${refusal.code}`) : t('title'),
    description: t(`${prefix}${refusal.code}.${canManageSettings ? 'admin' : 'other'}`, { modules, limits }),
    ...(canManageSettings ? { settingsLink: { label: t('openSettings'), href: LICENSE_SETTINGS_PATH } } : {}),
  };
}
