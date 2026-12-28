import { LicenseModuleType, type LicenseService } from '../license/license.service';
import { serverSettings } from '../settings/server-settings';

/** Whether this installation may use billing; the same check the license guard makes. */
async function isBillingLicensed(license: Pick<LicenseService, 'verifyLicense'>): Promise<boolean> {
  try {
    await license.verifyLicense({ modules: [LicenseModuleType.BILLING] });
    return true;
  } catch {
    return false;
  }
}

/** Whether prices, balances and payments may be shown: billing is licensed and no administrator hid it. */
export async function isBillingShown(license: Pick<LicenseService, 'verifyLicense'>): Promise<boolean> {
  return !serverSettings().hideBilling && (await isBillingLicensed(license));
}
