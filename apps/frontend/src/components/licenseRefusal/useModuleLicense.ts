import { LicenseRefusalCode } from '@attraccess/application-models';
import { useGetLicenseInformation, type LicenseDataDto } from '@attraccess/react-query-client';
import { useCallback } from 'react';
import { useAuth } from '../../hooks/useAuth';
import type { LicenseRefusal } from '../../utils/apiError';

/**
 * - `loading`: the license is not known yet; send no request the module gates.
 * - `licensed`: the license is valid and includes the module.
 * - `missing`: the API would refuse the module's requests; `refusal` says why.
 * - `unknown`: the license could not be read; the page behaves as before and the API decides. This holds from the first
 *   failed request on, so the page does not stay empty while the query retries, and keeps holding through later
 *   refetches (window focus, reconnect), so they do not unmount the page. It also holds while the request waits for
 *   the network (offline), so an offline start does not leave the page blank.
 */
export type ModuleLicenseStatus = 'loading' | 'licensed' | 'missing' | 'unknown';

export interface ModuleLicense {
  status: ModuleLicenseStatus;
  /** Why the API refuses the module, set only when `status` is `missing`. */
  refusal: LicenseRefusal | null;
}

/**
 * The refusal the API's license guard (`RequiresLicense`) would answer a request of `module` with, in the guard's
 * order: no key, then no valid key, then the missing module. Null when the license allows the module.
 */
export function moduleLicenseRefusal(license: LicenseDataDto, module: string): LicenseRefusal | null {
  if (!license.valid) {
    const code =
      license.reason === LicenseRefusalCode.KeyNotConfigured
        ? LicenseRefusalCode.KeyNotConfigured
        : LicenseRefusalCode.NotValid;
    return { code, modules: [], usageLimits: [] };
  }
  if (!license.modules.includes(module)) {
    return { code: LicenseRefusalCode.ModuleMissing, modules: [module], usageLimits: [] };
  }
  return null;
}

/** Reads the license once for this mount; no request goes out while signed out. */
function useLicenseState(): { license: LicenseDataDto | undefined; isLoading: boolean } {
  const { isAuthenticated } = useAuth();
  const {
    data: license,
    isPending,
    failureCount,
    isFetchedAfterMount,
    fetchStatus,
  } = useGetLicenseInformation({}, undefined, { enabled: isAuthenticated });
  if (license) return { license, isLoading: false };
  // A refetch of a query without data resets `failureCount`; `isFetchedAfterMount` stays true once a request of this
  // mount has failed. An error left in the cache from before (e.g. the 401 while signed out) does not count.
  const isFirstFetch = isPending && fetchStatus !== 'paused' && !failureCount && !isFetchedAfterMount;
  return { license: undefined, isLoading: isFirstFetch };
}

/** Whether the license allows `module`, mirroring the API's license guard, so a page can skip requests it refuses. */
export function useModuleLicense(module: string): ModuleLicense {
  const { license, isLoading } = useLicenseState();
  if (!license) {
    return { status: isLoading ? 'loading' : 'unknown', refusal: null };
  }
  const refusal = moduleLicenseRefusal(license, module);
  return { status: refusal ? 'missing' : 'licensed', refusal };
}

export interface ModuleLicenses {
  /** False while the license is still loading; true once it is known or failed to load. */
  isSettled: boolean;
  /** True only for a valid license that includes `module`; loading and failed licenses count as not licensed. */
  isModuleLicensed: (module: string) => boolean;
}

/** `useModuleLicense` for sites that check a list of modules (sidebar, dashboard), with the same semantics. */
export function useModuleLicenses(): ModuleLicenses {
  const { license, isLoading } = useLicenseState();
  const isModuleLicensed = useCallback(
    (module: string) => !!license && moduleLicenseRefusal(license, module) === null,
    [license],
  );
  return { isSettled: !isLoading, isModuleLicensed };
}
