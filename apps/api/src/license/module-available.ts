import { LicenseError, type LicenseModuleType, type LicenseService } from './license.service';

/**
 * Whether the module is in effect: granted by a valid license and not switched off. A missing module behaves as if it
 * had never existed. A failure that is not about the license (the database is away) is thrown, so that no caller takes
 * it for a missing module and, for example, stops charging, releases a blocked resource or opens password access.
 */
export async function isModuleAvailable(
  license: Pick<LicenseService, 'verifyLicense'>,
  module: LicenseModuleType,
): Promise<boolean> {
  try {
    await license.verifyLicense({ modules: [module] });
    return true;
  } catch (error) {
    if (error instanceof LicenseError) return false;
    throw error;
  }
}
