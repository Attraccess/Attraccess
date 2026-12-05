import { Logger } from '@nestjs/common';
import { APP_KEYS, APP_PARENT } from './constants';
import type { SettingsStoreService } from './settings-store.service';

const logger = new Logger('LicenseKeyStorage');

/**
 * The stored license keys, in the order they were added. Shared by {@link SettingsService} and the plugin license
 * evaluation at startup, which runs before the Nest container exists.
 *
 * Installations from before several keys were possible hold one key in `license_key` (also where the `LICENSE_KEY`
 * environment seed writes). It reads as a list of one until the list is written for the first time.
 */
export async function readStoredLicenseKeys(store: SettingsStoreService): Promise<string[]> {
  const { value: list } = await store.getSecretSetting(APP_PARENT, APP_KEYS.licenseKeys);
  if (list) return parseKeyList(list);
  const { value: single } = await store.getSecretSetting(APP_PARENT, APP_KEYS.licenseKey);
  return single ? [single] : [];
}

export async function writeStoredLicenseKeys(store: SettingsStoreService, keys: string[]): Promise<void> {
  if (keys.length === 0) {
    // The old setting first: were only the list gone, the old key would count again.
    await store.setSecretSetting(APP_PARENT, APP_KEYS.licenseKey, null);
    await store.setSecretSetting(APP_PARENT, APP_KEYS.licenseKeys, null);
    return;
  }
  await store.setSecretSetting(APP_PARENT, APP_KEYS.licenseKeys, JSON.stringify(keys));
  try {
    // The list now takes precedence, so a leftover old key no longer counts; removing it is only tidying up.
    await store.setSecretSetting(APP_PARENT, APP_KEYS.licenseKey, null);
  } catch (error) {
    logger.warn(
      `Could not remove the old single license key setting (${(error as Error)?.name}); the stored key list takes precedence.`,
    );
  }
}

/**
 * A value that is not a key list (the encryption secret changed, so it could not be decrypted) is returned as one key:
 * it fails verification, which keeps the API from starting as if no license had ever been entered.
 */
function parseKeyList(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed) && parsed.every((key) => typeof key === 'string')) return parsed;
  } catch {
    // Not JSON, see above.
  }
  return [value];
}
