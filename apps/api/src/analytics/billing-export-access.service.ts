import { Injectable } from '@nestjs/common';
import { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { LicenseError, LicenseModuleType, LicenseService } from '../license/license.service';

/**
 * Billing export access: `billing.read` and the `billing` license module. Callers also need `resources.reports.export`
 * for the CSV export area; the endpoints require that permission before they ask this service.
 */
@Injectable()
export class BillingExportAccessService {
  public constructor(private readonly licenseService: LicenseService) {}

  public async canExportBilling(user: Pick<AuthenticatedUser, 'effectivePermissions'>): Promise<boolean> {
    if (!user.effectivePermissions?.has('billing.read')) {
      return false;
    }
    try {
      await this.licenseService.verifyLicense({ modules: [LicenseModuleType.BILLING] });
      return true;
    } catch (error) {
      // Only a license answer means "no access"; a failure behind it (database away) surfaces as an error.
      if (error instanceof LicenseError) return false;
      throw error;
    }
  }
}
