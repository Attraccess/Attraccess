import { LicenseModuleType, type LicenseService } from '../../license/license.service';
import { isModuleAvailable } from '../../license/module-available';

/**
 * Whether the license includes the SCADA feed. A failure that is not about the license (the database is away) is
 * thrown, so that callers can keep what they have instead of taking it for a lost license.
 */
export function scadaLicensed(license: Pick<LicenseService, 'verifyLicense'>): Promise<boolean> {
  return isModuleAvailable(license, LicenseModuleType.SCADA);
}
