import { LicenseModuleType, type LicenseService } from '../license/license.service';

/** Whether this installation may use billing; the same check the license guard makes. */
export async function isBillingLicensed(license: Pick<LicenseService, 'verifyLicense'>): Promise<boolean> {
  try {
    await license.verifyLicense({ modules: [LicenseModuleType.BILLING] });
    return true;
  } catch {
    return false;
  }
}
