import { BillingExportAccessService } from './billing-export-access.service';
import { LicenseModuleType, LicenseService } from '../license/license.service';

describe('BillingExportAccessService', () => {
  const verifyLicense = jest.fn();
  const service = new BillingExportAccessService({ verifyLicense } as unknown as LicenseService);
  const user = (...permissions: string[]) => ({ effectivePermissions: new Set(permissions) }) as never;

  beforeEach(() => {
    verifyLicense.mockReset().mockResolvedValue({});
  });

  it('allows billing.read with the billing license module', async () => {
    await expect(service.canExportBilling(user('billing.read'))).resolves.toBe(true);
    expect(verifyLicense).toHaveBeenCalledWith({ modules: [LicenseModuleType.BILLING] });
  });

  it.each([[['billing.manage']], [['resources.reports.export']], [[]]])(
    'denies %j without billing.read, without asking the license',
    async (held) => {
      await expect(service.canExportBilling(user(...held))).resolves.toBe(false);
      expect(verifyLicense).not.toHaveBeenCalled();
    },
  );

  it('denies billing.read without the billing license module', async () => {
    verifyLicense.mockRejectedValue(new Error('missing module'));

    await expect(service.canExportBilling(user('billing.read'))).resolves.toBe(false);
  });
});
