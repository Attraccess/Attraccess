import { LicenseModuleType, type LicenseService } from '../../license/license.service';
import { isModuleAvailable } from '../../license/module-available';

/**
 * Whether maintenance is in effect: granted by the license and not switched off. A failure that is not about the license
 * is thrown, so it never releases a resource that is blocked.
 */
export function isMaintenanceLicensed(license: Pick<LicenseService, 'verifyLicense'>): Promise<boolean> {
  return isModuleAvailable(license, LicenseModuleType.MAINTENANCE);
}
