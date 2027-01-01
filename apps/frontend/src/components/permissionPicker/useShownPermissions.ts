import { useCallback } from 'react';
import type { SystemPermission } from '@attraccess/shared';
import { useLicensedModules } from '../licenseRefusal/useLicensedModules';

// Permissions that only guard a license module's features. Plugin permissions leave with their plugin.
// `resources.maintenance.manage` is not one of them: it also governs resource health, which works without the
// maintenance module (`useRbacCatalogTranslations` renames it then).
const PERMISSION_MODULES: Partial<Record<SystemPermission, string>> = {
  'billing.read': 'billing',
  'billing.manage': 'billing',
  'users.rfid-cards.manage': 'attractap',
  'system.sso.manage': 'sso',
};

/**
 * Whether a permission is offered, listed and counted: not while its module is missing. Shared by everything that
 * shows permissions: the permission picker, the role drawer and role table, a user's effective permissions, the API
 * token and MCP tables, and the MCP consent page.
 */
export function useShownPermissions() {
  const { isModuleLicensed } = useLicensedModules();
  return useCallback(
    (permissionKey: string) => {
      const module = PERMISSION_MODULES[permissionKey as SystemPermission];
      return !module || isModuleLicensed(module);
    },
    [isModuleLicensed],
  );
}
