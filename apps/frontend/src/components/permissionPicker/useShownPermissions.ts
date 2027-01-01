import { useCallback } from 'react';
import { useLicensedModules } from '../licenseRefusal/useLicensedModules';

// Permissions that only guard a license module's features. Plugin permissions leave with their plugin.
const PERMISSION_MODULES: Partial<Record<string, string>> = {
  'billing.read': 'billing',
  'billing.manage': 'billing',
  'resources.maintenance.manage': 'maintenance',
  'users.rfid-cards.manage': 'attractap',
  'system.sso.manage': 'sso',
};

/**
 * Whether a permission is offered and listed: not while its module is missing. Shared by the permission picker, the
 * role drawer and a user's effective permissions.
 */
export function useShownPermissions() {
  const { isModuleLicensed } = useLicensedModules();
  return useCallback(
    (permissionKey: string) => {
      const module = PERMISSION_MODULES[permissionKey];
      return !module || isModuleLicensed(module);
    },
    [isModuleLicensed],
  );
}
