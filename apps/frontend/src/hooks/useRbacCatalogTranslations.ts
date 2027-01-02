import { useCallback, useMemo } from 'react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { SystemPermission } from '@attraccess/shared';
import { useModuleLicense } from '../components/licenseRefusal/useModuleLicense';
import en from '../global-translations/rbac-catalog.en.json';
import de from '../global-translations/rbac-catalog.de.json';

// The core permission catalog and the system roles are seeded in English by the API.
// Translate them by their stable key here; custom roles keep the API value. Plugin
// permissions carry their own English and German texts, chosen by the current language
// with English, then the key, as fallbacks.

// Without the maintenance module, this permission is only about resource health; its texts must not name maintenance.
const MAINTENANCE_PERMISSION: SystemPermission = 'resources.maintenance.manage';
const HEALTH_ONLY_TEXTS = 'resources.maintenance.healthOnly';

export interface PermissionLike {
  key: string;
  label?: string | null;
  description?: string | null;
  pluginName?: string | null;
  labelDe?: string | null;
  descriptionDe?: string | null;
  categoryLabel?: string | null;
  categoryLabelDe?: string | null;
}

interface RoleLike {
  key?: string | null;
  name?: string | null;
  description?: string | null;
}

export function useRbacCatalogTranslations() {
  const { t, tExists, language } = useTranslations({ en, de });

  const isMaintenanceMissing = useModuleLicense('maintenance').status === 'missing';

  const tr = useCallback((key: string, fallback: string) => (tExists(key) ? t(key) : fallback), [t, tExists]);
  // Apart from the permission texts: forms reset when these change, which the license must not cause.
  // Without a key there is nothing stable to look up, so the API value is used as it is.
  const roleName = useCallback(
    (role: RoleLike) => (role.key ? tr(`roles.${role.key}.name`, role.name ?? role.key) : (role.name ?? '')),
    [tr],
  );
  const roleDescription = useCallback(
    (role: RoleLike) =>
      role.key ? tr(`roles.${role.key}.description`, role.description ?? '') : (role.description ?? ''),
    [tr],
  );

  return useMemo(() => {
    const textsOf = (key: string) => (isMaintenanceMissing && key === MAINTENANCE_PERMISSION ? HEALTH_ONLY_TEXTS : key);
    const localized = (english: string | null | undefined, german: string | null | undefined) =>
      (language === 'de' ? german : null) || english || null;

    return {
      permissionLabel: (permission: PermissionLike) =>
        permission.pluginName
          ? (localized(permission.label, permission.labelDe) ?? permission.key)
          : tr(`permissions.${textsOf(permission.key)}.label`, permission.label ?? permission.key),
      permissionDescription: (permission: PermissionLike) =>
        permission.pluginName
          ? (localized(permission.description, permission.descriptionDe) ?? '')
          : tr(`permissions.${textsOf(permission.key)}.description`, permission.description ?? ''),
      // Plugin categories are named by any of their permissions; core ones by key
      permissionCategory: (category: string, permission?: PermissionLike) =>
        (permission?.pluginName ? localized(permission.categoryLabel, permission.categoryLabelDe) : null) ??
        tr(`categories.${category}`, permission?.pluginName ?? category),
      roleName,
      roleDescription,
    };
  }, [tr, language, isMaintenanceMissing, roleName, roleDescription]);
}
