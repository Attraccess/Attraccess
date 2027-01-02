import { changeLicenseModuleSwitch, readDisabledLicenseModules } from './license-module-storage';
import type { SettingsStoreService } from './settings-store.service';

describe('license module storage', () => {
  const store = (initial: string | null = null) => {
    let value = initial;
    return {
      store: {
        getPlainSetting: async () => value,
        changeLockedPlainSetting: async (
          _lock: string,
          _parent: string,
          _key: string,
          change: (current: string | null) => string | null,
        ) => {
          value = change(value);
        },
      } as unknown as SettingsStoreService,
      stored: () => value,
    };
  };

  it('stores only the switched-off modules and removes the setting when none is left', async () => {
    const { store: settings, stored } = store();
    await expect(changeLicenseModuleSwitch(settings, 'sso', false)).resolves.toBe(true);
    await expect(changeLicenseModuleSwitch(settings, 'billing', false)).resolves.toBe(true);
    expect(stored()).toBe('["billing","sso"]');
    await expect(readDisabledLicenseModules(settings)).resolves.toEqual(['billing', 'sso']);
    await expect(changeLicenseModuleSwitch(settings, 'sso', true)).resolves.toBe(false);
    await expect(changeLicenseModuleSwitch(settings, 'billing', true)).resolves.toBe(false);
    expect(stored()).toBeNull();
  });

  it.each([null, 'not json', '{"a":1}'])('reads %s as nothing switched off', async (value) => {
    await expect(readDisabledLicenseModules(store(value).store)).resolves.toEqual([]);
  });
});
