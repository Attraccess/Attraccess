import { useCallback } from 'react';
import { useLicenseState } from './useLicenseState';
import { moduleLicenseRefusal } from './useModuleLicense';

export interface LicensedModules {
  /** False while the license is still loading (and while signed out); true once it is known or failed to load. */
  isSettled: boolean;
  /** True only for a valid license that includes `module`; loading and failed licenses count as not licensed. */
  isModuleLicensed: (module: string) => boolean;
  /** True only when the license is known and refuses `module`; not while it loads, nor when it failed to load. */
  isModuleMissing: (module: string) => boolean;
}

/** `useModuleLicense` for sites that check several modules (sidebar, dashboard), with the same semantics. */
export function useLicensedModules(): LicensedModules {
  const { license, isLoading } = useLicenseState();
  const isModuleLicensed = useCallback(
    (module: string) => !!license && moduleLicenseRefusal(license, module) === null,
    [license],
  );
  const isModuleMissing = useCallback(
    (module: string) => !!license && moduleLicenseRefusal(license, module) !== null,
    [license],
  );
  return { isSettled: !isLoading, isModuleLicensed, isModuleMissing };
}
