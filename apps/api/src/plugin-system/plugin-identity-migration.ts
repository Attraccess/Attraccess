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
  memoizedLegacyIds,
  type PluginIdentityClaim,
  pluginIdOf,
  recordedLegacyIdEntries,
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

/** What the legacy ids of a plugin are judged against: the recorded legacy ids and the installed plugins. */
export interface PluginIdentityContext {
  /** Legacy ids recorded per plugin name (plugin data records, of installed and of removed plugins). */
  readonly recorded: ReadonlyMap<string, readonly string[]>;
  /** The discovered plugins. */
  readonly discovered: readonly Pick<LoadedPluginManifest, 'name' | 'pluginDirectory'>[];
}

/** The recorded ids held in memory since boot and the current discovery. */
export function currentIdentityContext(
  recorded: ReadonlyMap<string, readonly string[]> = recordedLegacyIdEntries(),
): PluginIdentityContext {
  return { recorded, discovered: PluginService.getDiscoveredPlugins() };
}

/**
 * Every id the plugin may have had before (see `legacyPluginIdsOf`): what the boot migration moves readers and BLE
 * endpoints from, what decryption falls back to (see EncryptionService), what a data delete covers. An id that another
 * installed or recorded plugin holds is never among them. `pluginDirectory` is the plugin's folder when it is
 * installed; its npm state and package.json name its package names.
 */
export function pluginLegacyIds(
  plugin: { readonly name: string; readonly pluginDirectory?: string },
  context: PluginIdentityContext = currentIdentityContext(),
): string[] {
  if (typeof plugin.name !== 'string') return [];
  const others: PluginIdentityClaim[] = [
    ...context.discovered.map((manifest) => ({
      name: manifest.name,
      pluginDirectory: manifest.pluginDirectory,
      recordedIds: typeof manifest.name === 'string' ? context.recorded.get(manifest.name) : undefined,
    })),
    ...[...context.recorded].map(([name, recordedIds]) => ({ name, recordedIds })),
  ];
  return legacyPluginIdsOf(
    {
      name: plugin.name,
      pluginDirectory: plugin.pluginDirectory,
      packageNames: plugin.pluginDirectory ? packageNamesOf({ pluginDirectory: plugin.pluginDirectory }) : [],
      recordedIds: context.recorded.get(plugin.name),
    },
    others,
  );
}

/**
 * The legacy ids of a running plugin, for its decryption fallback and its audit reads: computed when first needed and
 * kept until the recorded ids change (folders do not change before a restart).
 */
export function runningPluginLegacyIds(
  manifest: Pick<LoadedPluginManifest, 'name' | 'pluginDirectory'>,
): readonly string[] {
  return memoizedLegacyIds(manifest, () => pluginLegacyIds(manifest));
}

/**
 * Loads the recorded legacy ids without migrating anything, for a replica that skips the database migrations: its
 * decryption still falls back to the keys of the ids another replica recorded. A failure is logged and never blocks
 * boot.
 */
export async function loadRecordedLegacyIds(
  store: PluginDataStore = PluginMigrationService.dataStore(),
): Promise<void> {
  try {
    setRecordedLegacyIds((await store.listRecords()).map((record) => [record.pluginName, record.legacyPluginIds]));
  } catch (error) {
    logger.error(
      'Could not read the plugin data records; values encrypted under older plugin ids may not decrypt',
      error as Error,
    );
  }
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
  const discovered = PluginService.getDiscoveredPlugins();
  for (const manifest of discovered) {
    if (typeof manifest.name !== 'string' || !manifest.pluginDirectory) continue;
    const id = pluginIdOf(manifest.name);
    // A second copy of the same plugin name keeps its folder's id; the data belongs to the copy that owns the name.
    if (manifest.id !== id) continue;
    const folderId = folderPluginId(manifest.pluginDirectory);
    const legacy = pluginLegacyIds(manifest, { recorded, discovered });
    try {
      // The id the folder actually gave it is remembered, so a later install of another type still finds it. A
      // folder id that is another plugin's own (a hand-placed folder named after it) is not the plugin's to keep.
      const known = recorded.get(manifest.name) ?? [];
      if (legacy.includes(folderId) && !known.includes(folderId)) {
        await store.recordLegacyIds(manifest.name, [folderId]);
        recorded.set(manifest.name, [...known, folderId]);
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
