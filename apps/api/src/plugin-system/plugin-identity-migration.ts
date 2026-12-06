import { Logger } from '@nestjs/common';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { readInstalledNpmPlugins } from './npm/package-models';
import type { PluginDataStore } from './persistence/plugin-data-store.port';
import { PluginMigrationService } from './plugin-migration.service';
import type { LoadedPluginManifest } from './plugin.manifest';
import { PluginService } from './plugin.service';
import {
  folderPluginId,
  legacyPluginIdsOf,
  pluginIdOf,
  recordedLegacyIdsOf,
  setRecordedLegacyIds,
} from './runtime/plugin-identity';

const logger = new Logger('PluginIdentity');

/** The npm package names a plugin folder is known by: the npm state's record of it, and its own package.json. */
export function packageNamesOf(manifest: Pick<LoadedPluginManifest, 'pluginDirectory'>): string[] {
  const names = readInstalledNpmPlugins()
    .filter((installed) => installed.installPath === manifest.pluginDirectory)
    .map((installed) => installed.name);
  const packageJson = join(PluginService.PLUGIN_PATH, manifest.pluginDirectory, 'package.json');
  try {
    if (existsSync(packageJson)) {
      const name = (JSON.parse(readFileSync(packageJson, 'utf8')) as { name?: unknown }).name;
      if (typeof name === 'string' && name.length <= 214) names.push(name);
    }
  } catch {
    // An unreadable package.json names nothing.
  }
  return [...new Set(names)];
}

/** Every id the plugin may have had before: decryption falls back to their keys (see EncryptionService). */
export function pluginLegacyIds(manifest: Pick<LoadedPluginManifest, 'name' | 'pluginDirectory'>): string[] {
  return legacyPluginIdsOf({
    name: manifest.name,
    pluginDirectory: manifest.pluginDirectory,
    packageNames: packageNamesOf(manifest),
    recordedIds: recordedLegacyIdsOf(manifest.name),
  });
}

/**
 * The boot step of ATT-1529: the plugin id follows the plugin name instead of its folder. For every discovered plugin
 * whose folder gave it another id, that id is recorded and its readers and BLE endpoints move to the new id. Runs
 * after the plugin storage migrations and before any plugin code; idempotent and safe for replicas starting together
 * (the store serialises the moves). A failure is logged and never blocks boot. Afterwards the recorded legacy ids are
 * held in memory for the decryption fallback.
 */
export async function migratePluginIdentities(
  store: PluginDataStore = PluginMigrationService.dataStore(),
): Promise<void> {
  let recorded: Map<string, readonly string[]>;
  try {
    recorded = new Map((await store.listRecords()).map((record) => [record.pluginName, record.legacyPluginIds]));
  } catch (error) {
    logger.error('Could not read the plugin data records; plugin ids are not migrated this boot', error as Error);
    return;
  }
  for (const manifest of PluginService.getDiscoveredPlugins()) {
    if (typeof manifest.name !== 'string' || !manifest.pluginDirectory) continue;
    const id = pluginIdOf(manifest.name);
    // A second copy of the same plugin name keeps its folder's id; the data belongs to the copy that owns the name.
    if (manifest.id !== id) continue;
    const folderId = folderPluginId(manifest.pluginDirectory);
    const legacy = legacyPluginIdsOf({
      name: manifest.name,
      pluginDirectory: manifest.pluginDirectory,
      packageNames: packageNamesOf(manifest),
      recordedIds: recorded.get(manifest.name),
    });
    try {
      // The id the folder actually gave it is remembered, so a later install of another type still finds it.
      if (folderId !== id && !(recorded.get(manifest.name) ?? []).includes(folderId)) {
        await store.recordLegacyIds(manifest.name, [folderId]);
        recorded.set(manifest.name, [...(recorded.get(manifest.name) ?? []), folderId]);
      }
      const moved = await store.moveIdentity(legacy, id);
      if (moved.readers + moved.bleEndpoints > 0) {
        logger.log(
          `Moved ${moved.readers} reader(s) and ${moved.bleEndpoints} BLE endpoint(s) of plugin "${manifest.name}" ` +
            'to its install-independent id.',
        );
      }
    } catch (error) {
      logger.error(`Could not migrate the id of plugin "${manifest.name}"`, error as Error);
    }
  }
  setRecordedLegacyIds(recorded);
}
