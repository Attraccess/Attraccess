import { ACCEPTS_TEST_LICENSES } from '../license/test-licenses.gate';
import { APP_KEYS, APP_PARENT } from './constants';
import type { SettingsStoreService } from './settings-store.service';

/**
 * The stored license keys, in the order they were added. Shared by {@link SettingsService} and the plugin license
 * evaluation at startup, which runs before the Nest container exists.
 *
 * Installations from before several keys were possible hold one key in `license_key` (also where the `LICENSE_KEY`
 * environment seed writes). It reads as a list of one until the list is written for the first time.
 */
export async function readStoredLicenseKeys(store: SettingsStoreService): Promise<string[]> {
  return readLicenseKeysWith(async (parent, key) => (await store.getSecretSetting(parent, key)).value);
}

/**
 * Applies `change` to the stored keys as one locked read-change-write (see `SettingsStoreService.withLockedSecrets`):
 * the keys are read fresh from the database, so a key another API node added a moment ago is kept. When `change`
 * throws, nothing is written.
 */
export async function changeStoredLicenseKeys(
  store: SettingsStoreService,
  change: (keys: string[]) => string[],
): Promise<void> {
  await store.withLockedSecrets('licenseKeys', async (secrets) => {
    const keys = change(await readLicenseKeysWith((parent, key) => secrets.read(parent, key)));
    // The list takes precedence once written; the old single key setting goes in the same transaction.
    await secrets.write(APP_PARENT, APP_KEYS.licenseKey, null);
    await secrets.write(APP_PARENT, APP_KEYS.licenseKeys, keys.length > 0 ? JSON.stringify(keys) : null);
  });
}

/** The key list when written, otherwise the old single key as a list of one; `read` returns decrypted values. */
async function readLicenseKeysWith(read: (parent: string, key: string) => Promise<string | null>): Promise<string[]> {
  const list = await read(APP_PARENT, APP_KEYS.licenseKeys);
  if (list) return parseKeyList(list);
  const single = await read(APP_PARENT, APP_KEYS.licenseKey);
  return single ? [single] : [];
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

/** Drops this node's cached license settings (keys and module switches) after another API node changed them. */
export function forgetLicenseSettings(store: SettingsStoreService): void {
  for (const key of [
    APP_KEYS.licenseKeys,
    APP_KEYS.licenseKey,
    APP_KEYS.managedLicenseKeys,
    APP_KEYS.developmentLicenseKeys,
    APP_KEYS.disabledLicenseModules,
  ]) {
    store.forget(APP_PARENT, key);
  }
}

/** The keys the license server manages, as the last applied key list left them. */
export interface ManagedLicenseKeyState {
  instanceId: string;
  /** Version of the applied key list. */
  version: number;
  keys: { lid: string; key: string }[];
}

export async function readManagedLicenseKeyState(store: SettingsStoreService): Promise<ManagedLicenseKeyState | null> {
  const { value } = await store.getSecretSetting(APP_PARENT, APP_KEYS.managedLicenseKeys);
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<ManagedLicenseKeyState>;
    if (
      typeof parsed.instanceId === 'string' &&
      typeof parsed.version === 'number' &&
      Array.isArray(parsed.keys) &&
      parsed.keys.every((entry) => typeof entry?.lid === 'string' && typeof entry?.key === 'string')
    ) {
      return { instanceId: parsed.instanceId, version: parsed.version, keys: parsed.keys };
    }
  } catch {
    // Not JSON: see below.
  }
  // Unreadable (the encryption secret changed): the next list from the server replaces it.
  return null;
}

export async function writeManagedLicenseKeyState(
  store: SettingsStoreService,
  state: ManagedLicenseKeyState | null,
): Promise<void> {
  await store.setSecretSetting(APP_PARENT, APP_KEYS.managedLicenseKeys, state ? JSON.stringify(state) : null);
}

/** Every key that counts: the manual keys, then the managed ones. Used where keys are verified. */
export async function readAllStoredLicenseKeys(store: SettingsStoreService): Promise<string[]> {
  const [manual, managed] = await Promise.all([readStoredLicenseKeys(store), readManagedLicenseKeyState(store)]);
  return [...manual, ...(managed?.keys.map((entry) => entry.key) ?? [])];
}

/**
 * The TEST keys `pnpm serve --license` stored. Builds that do not accept TEST keys never read the setting (the gate of
 * license/test-licenses.gate.ts sits here, so no caller can skip it). A value that is not a list of strings counts as no
 * keys.
 */
export async function readDevelopmentLicenseKeySetting(
  store: SettingsStoreService,
  acceptsTestLicenses: boolean = ACCEPTS_TEST_LICENSES,
): Promise<string[]> {
  if (!acceptsTestLicenses) return [];
  const value = await store.getPlainSetting(APP_PARENT, APP_KEYS.developmentLicenseKeys);
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed.filter((key): key is string => typeof key === 'string' && key !== '');
  } catch {
    // Not JSON: no keys.
  }
  return [];
}
