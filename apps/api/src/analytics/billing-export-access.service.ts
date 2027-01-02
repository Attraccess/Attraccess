import { Injectable } from '@nestjs/common';
import { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { isBillingLicensed } from '../billing/billing-license';
import { LicenseService } from '../license/license.service';

/**
 * Billing export access: `billing.read` and the `billing` license module. Callers also need `resources.reports.export`
 * for the CSV export area; the endpoints require that permission before they ask this service.
 */
@Injectable()
export class BillingExportAccessService {
  public constructor(private readonly licenseService: LicenseService) {}

  public async canExportBilling(user: Pick<AuthenticatedUser, 'effectivePermissions'>): Promise<boolean> {
    return !!user.effectivePermissions?.has('billing.read') && (await isBillingLicensed(this.licenseService));
  }
}
