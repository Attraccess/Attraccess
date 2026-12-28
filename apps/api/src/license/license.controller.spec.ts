import { SERVER_SETTINGS_DEFAULTS, useServerSettings } from '../settings/server-settings';
import { LicenseController } from './license.controller';
import type { LicenseService } from './license.service';

describe('LicenseController', () => {
  const license = { valid: true, modules: ['billing'], usageLimits: {}, isNonProfit: true };
  const controller = new LicenseController({ getLicenseData: async () => license } as unknown as LicenseService);

  afterEach(() => useServerSettings(SERVER_SETTINGS_DEFAULTS));

  it.each([true, false])('says whether billing is hidden (%s) and keeps the license as it is', async (hideBilling) => {
    useServerSettings({ ...SERVER_SETTINGS_DEFAULTS, hideBilling });

    expect(await controller.getLicense()).toEqual({ ...license, billingHidden: hideBilling });
  });
});
