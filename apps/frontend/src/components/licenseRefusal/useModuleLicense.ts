import { LicenseRefusalCode } from '@attraccess/application-models';
import { useGetLicenseInformation, type LicenseDataDto } from '@attraccess/react-query-client';
import type { LicenseRefusal } from '../../utils/apiError';

/**
 * - `loading`: the license is not known yet; send no request the module gates.
 * - `licensed`: the license is valid and includes the module.
 * - `missing`: the API would refuse the module's requests; `refusal` says why.
 * - `unknown`: the license could not be read; the page behaves as before and the API decides. This holds from the first
 *   failed request on, so the page does not stay empty while the query retries.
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

/** Whether the license allows `module`, mirroring the API's license guard, so a page can skip requests it refuses. */
export function useModuleLicense(module: string): ModuleLicense {
  const { data: license, isPending, failureCount } = useGetLicenseInformation();
  if (!license) {
    return { status: isPending && !failureCount ? 'loading' : 'unknown', refusal: null };
  }
  const refusal = moduleLicenseRefusal(license, module);
  return { status: refusal ? 'missing' : 'licensed', refusal };
}
