import { LicenseError, LicenseModuleType, type LicenseService } from '../../license/license.service';

/**
 * Whether the license includes the SCADA feed. A failure that is not about the license (the database is away) is
 * thrown, so that callers can keep what they have instead of taking it for a lost license.
 */
export async function scadaLicensed(license: Pick<LicenseService, 'verifyLicense'>): Promise<boolean> {
  try {
    await license.verifyLicense({ modules: [LicenseModuleType.SCADA] });
    return true;
  } catch (error) {
    if (error instanceof LicenseError) return false;
    throw error;
  }
}
