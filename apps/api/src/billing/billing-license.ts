import type { UsageMeterRate } from '@attraccess/application-models';
import { LicenseModuleType, type LicenseService } from '../license/license.service';
import { isModuleAvailable } from '../license/module-available';

/**
 * Whether billing is in effect: granted by the license and not switched off. Without it nothing is charged and no
 * amount is shown. A failure that is not about the license is thrown, so it never reads as "do not charge".
 */
export function isBillingLicensed(license: Pick<LicenseService, 'verifyLicense'>): Promise<boolean> {
  return isModuleAvailable(license, LicenseModuleType.BILLING);
}

/**
 * The prices a usage part carries when billing is missing at its start: none, with meters that only record. Such a part
 * has no pending bill either, so it is never charged, also when billing is back before it ends.
 */
export function unbilledPricing(meterRates: UsageMeterRate[] | null | undefined) {
  return {
    sessionDurationCreditsPerMinute: 0,
    operatingDurationCreditsPerMinute: 0,
    creditsPerUsage: 0,
    meterRates: (meterRates ?? []).map((meter) => ({ ...meter, creditsPerUnit: 0 })),
  };
}
