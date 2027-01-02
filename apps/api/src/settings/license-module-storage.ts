import { APP_KEYS, APP_PARENT } from './constants';
import type { SettingsStoreService } from './settings-store.service';

/**
 * The licensed modules an administrator switched off. Only these are stored: every module is on by default, also one
 * the license grants later, and a choice survives the removal of the key that granted the module.
 */
export async function readDisabledLicenseModules(store: SettingsStoreService): Promise<string[]> {
  return parseModuleList(await store.getPlainSetting(APP_PARENT, APP_KEYS.disabledLicenseModules));
}

/** Switches one module, as one locked read-change-write; returns whether it was on before. */
export async function changeLicenseModuleSwitch(
  store: SettingsStoreService,
  module: string,
  enabled: boolean,
): Promise<boolean> {
  let wasEnabled = true;
  await store.changeLockedPlainSetting('licenseModules', APP_PARENT, APP_KEYS.disabledLicenseModules, (value) => {
    const disabled = new Set(parseModuleList(value));
    wasEnabled = !disabled.has(module);
    if (enabled) disabled.delete(module);
    else disabled.add(module);
    return disabled.size > 0 ? JSON.stringify([...disabled].sort()) : null;
  });
  return wasEnabled;
}

/** A value that is not a list of strings counts as nothing switched off. */
function parseModuleList(value: string | null): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed.filter((module): module is string => typeof module === 'string');
  } catch {
    // Not JSON: nothing is switched off.
  }
  return [];
}
