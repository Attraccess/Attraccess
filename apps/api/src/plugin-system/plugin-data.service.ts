import { BadRequestException, Inject, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { PluginBleService } from './ble/plugin-ble.service';
import {
  PLUGIN_DATA_STORE,
  type PluginDataRecord,
  type PluginDataStore,
  type PluginOwnedRowCounts,
} from './persistence/plugin-data-store.port';
import { currentIdentityContext, packageNamesOf, pluginLegacyIds } from './plugin-identity-migration';
import { PluginMigrationService } from './plugin-migration.service';
import type { LoadedPluginManifest } from './plugin.manifest';
import { PluginService } from './plugin.service';
import { namespaceOf } from './plugin-storage/storage-compile';
import { foreignNamespaceOf, namespaceMatch } from './plugin-storage/storage-namespace';
import { PluginReadersService } from './readers/plugin-readers.service';
import { pluginIdOf, recordedLegacyIdEntries } from './runtime/plugin-identity';
import { isPluginRemoved, pluginsInstalledInThisProcess } from './runtime/removed-plugins';

/** A plugin's data as the host knows it, without the plugin's bundle. */
export interface PluginDataSummary {
  /** The plugin name, or null for rows whose plugin the host cannot name (their id matches no record). */
  readonly pluginName: string | null;
  /** The plugin's id (for an unnamed leftover: the id its rows carry). */
  readonly pluginId: string;
  readonly installed: boolean;
  /** The recorded tables of the plugin's storage. */
  readonly tables: readonly string[];
  readonly readers: number;
  readonly bleEndpoints: number;
  readonly hasData: boolean;
  readonly protected: boolean;
  readonly protectionReason: { readonly en: string; readonly de: string } | null;
  /**
   * The plugin may keep tables the host has no record of (a refused plugin that never migrated here, such as a 1.x
   * plugin): its data cannot be deleted by the host.
   */
  readonly storageUnknown: boolean;
  /** What deleting this data covers, exactly as the summary counted it. Symbol-keyed: never part of a response. */
  readonly [PLUGIN_DATA_TARGET]: PluginDataTarget;
}

/** Key of the {@link PluginDataTarget} a summary carries. */
export const PLUGIN_DATA_TARGET = Symbol('pluginDataTarget');

/** The ids whose readers and BLE endpoints a summary counted, and the record its tables come from. */
export interface PluginDataTarget {
  readonly ids: readonly string[];
  readonly record: PluginDataRecord | null;
}

/** The data records and row counts one call reads once and shares between the plugins it covers. */
interface PluginDataSnapshot {
  readonly records: readonly PluginDataRecord[];
  readonly counts: ReadonlyMap<string, PluginOwnedRowCounts>;
}

/** What a data delete did; `complete` is false when some of it failed (and was logged). */
export interface PluginDataDeletion {
  readonly pluginName: string | null;
  readonly pluginId: string;
  readonly tables: number;
  readonly readers: number;
  readonly bleEndpoints: number;
  readonly protected: boolean;
  readonly complete: boolean;
}

const NO_ROWS: PluginOwnedRowCounts = { readers: 0, bleEndpoints: 0 };

/**
 * The data the host keeps for a plugin: its storage tables (from the plugin data record, so no bundle is needed),
 * its readers and its BLE endpoints. Uninstall keeps the data unless the administrator chooses to delete it; the data
 * of plugins that are no longer installed is listed and can be deleted later. Data a plugin declares protected is
 * only deleted with the plugin name typed as confirmation.
 */
@Injectable()
export class PluginDataService {
  private static readonly logger = new Logger('PluginData');

  constructor(
    private readonly readers: PluginReadersService,
    private readonly ble: PluginBleService,
    @Optional() @Inject(PLUGIN_DATA_STORE) private readonly storeOverride?: PluginDataStore,
  ) {}

  private store(): PluginDataStore {
    return this.storeOverride ?? PluginMigrationService.dataStore();
  }

  /** The data of an installed plugin (or of one about to be removed). */
  async summaryOf(manifest: LoadedPluginManifest): Promise<PluginDataSummary> {
    return (await this.summariesOf([manifest]))[0];
  }

  /** The data of each installed plugin (or of each one about to be removed), in the order given. */
  async summariesOf(manifests: readonly LoadedPluginManifest[]): Promise<PluginDataSummary[]> {
    if (manifests.length === 0) return [];
    const snapshot = await this.snapshot();
    const summaries: PluginDataSummary[] = [];
    // One plugin after the other: a plugin without a record reads its storage bookkeeping on a connection of its own.
    for (const manifest of manifests) summaries.push(await this.summaryIn(manifest, snapshot));
    return summaries;
  }

  private async summaryIn(manifest: LoadedPluginManifest, snapshot: PluginDataSnapshot): Promise<PluginDataSummary> {
    // A manifest without a name (discovery keeps it as refused) has no data the host could name.
    if (typeof manifest.name !== 'string') return emptySummary(null, manifest.id);
    // A second copy of an installed plugin name (a refused 1.x copy next to its 2.0 build): the data is the other
    // copy's, so removing this one has none to keep or delete.
    if (manifest.id !== pluginIdOf(manifest.name)) return emptySummary(manifest.name, manifest.id);
    const record = snapshot.records.find((candidate) => candidate.pluginName === manifest.name) ?? null;
    const ids = this.idsOf(manifest.name, record, manifest, snapshot.records);
    const storageUnknown = await this.hasUnrecordedStorage(manifest.name, record);
    return summarize(manifest.name, ids, record, snapshot.counts, true, storageUnknown);
  }

  private async snapshot(): Promise<PluginDataSnapshot> {
    const [records, counts] = await Promise.all([this.store().listRecords(), this.store().countRowsByPluginId()]);
    return { records, counts };
  }

  /**
   * Whether the plugin keeps committed storage the host has no record of: it was quarantined, license-blocked or
   * failed its dependency or migration at the first boot after the upgrade, or it is a 1.x plugin. Read from the
   * storage bookkeeping of its namespace, without its bundle; an unreadable database counts as storage, so the host
   * never deletes data it cannot see.
   */
  private async hasUnrecordedStorage(pluginName: string, record: PluginDataRecord | null): Promise<boolean> {
    if (record?.storageRecorded) return false;
    return PluginMigrationService.hasCommittedStorage(pluginName);
  }

  /**
   * The data of plugins that are not installed: recorded storage, and readers or BLE endpoints whose id belongs to no
   * installed plugin. Rows whose id matches no record are listed by id. A plugin removed in this process counts as
   * not installed although discovery still lists it until the restart: its data is listed right after the removal. A
   * plugin installed again in this process (any install method) is installed: its data is not listed.
   */
  async listRemoved(): Promise<PluginDataSummary[]> {
    const { records, counts } = await this.snapshot();
    const installed = this.installedManifests();
    const installedNames = this.installedNames(installed);
    const installedNamespaces = this.installedNamespaces(installedNames, records);
    const claimed = new Set<string>();
    for (const manifest of installed) {
      claimed.add(manifest.id);
      const record = records.find((r) => r.pluginName === manifest.name) ?? null;
      for (const id of this.idsOf(manifest.name, record, manifest, records)) claimed.add(id);
    }
    // A plugin installed in this process is discovered only after the restart: the rows under its id are its own.
    for (const name of installedNames) claimed.add(pluginIdOf(name));
    // A manifest without a name (refused) is still installed: rows under its folder's id are not a removed plugin's.
    for (const manifest of PluginService.getDiscoveredPlugins()) {
      if (typeof manifest.name !== 'string' && !isPluginRemoved(manifest.id)) claimed.add(manifest.id);
    }
    const removed: PluginDataSummary[] = [];
    for (const record of records) {
      const ids = this.idsOf(record.pluginName, record, undefined, records).filter((id) => !claimed.has(id));
      ids.forEach((id) => claimed.add(id));
      // An installed plugin's data, or storage in the namespace of an installed plugin (`Demo` while `demo` is
      // installed, which shares its tables and bookkeeping): its rows stay claimed and nothing of it is offered.
      if (installedNames.has(record.pluginName) || sharesNamespace(record, installedNamespaces)) continue;
      let summary = summarize(record.pluginName, ids, record, counts, false, false);
      if (!summary.hasData) continue;
      if (await this.hasUnrecordedStorage(record.pluginName, record)) summary = { ...summary, storageUnknown: true };
      removed.push(summary);
    }
    for (const [id, rows] of counts) {
      if (claimed.has(id) || rows.readers + rows.bleEndpoints === 0) continue;
      removed.push(summarize(null, [id], null, counts, false, false));
    }
    return removed;
  }

  /** The discovered plugins that are installed: named, and not removed in this process (or installed again since). */
  private installedManifests(): LoadedPluginManifest[] {
    const installedAgain = pluginsInstalledInThisProcess();
    return PluginService.getDiscoveredPlugins().filter(
      (manifest) =>
        typeof manifest.name === 'string' && (!isPluginRemoved(manifest.id) || installedAgain.has(manifest.name)),
    );
  }

  /**
   * The names of the installed plugins, with those installed in this process that discovery finds after the restart. A
   * plugin whose manifest cannot be read is listed under its folder; its package names say which plugin it is.
   */
  private installedNames(installed: readonly LoadedPluginManifest[]): Set<string> {
    const packageNames = installed
      .filter((manifest) => manifest.id !== pluginIdOf(manifest.name))
      .flatMap((manifest) => packageNamesOf(manifest));
    return new Set([
      ...installed.map((manifest) => manifest.name),
      ...packageNames,
      ...pluginsInstalledInThisProcess(),
    ]);
  }

  /** The storage namespaces of the installed plugins: from their names, and as their records keep them. */
  private installedNamespaces(names: ReadonlySet<string>, records: readonly PluginDataRecord[]): Set<string> {
    const namespaces = new Set<string>();
    for (const name of names) {
      try {
        namespaces.add(namespaceOf(name));
      } catch {
        // A name without a namespace has no storage.
      }
    }
    for (const record of records) {
      if (!names.has(record.pluginName)) continue;
      if (record.namespace) namespaces.add(record.namespace);
      if (record.legacyNamespace) namespaces.add(record.legacyNamespace);
    }
    return namespaces;
  }

  /** The removed plugin whose data is listed under `pluginId`. */
  async findRemoved(pluginId: string): Promise<PluginDataSummary> {
    const summary = (await this.listRemoved()).find((candidate) => candidate.pluginId === pluginId);
    if (!summary) throw new NotFoundException('No data of a removed plugin with this id');
    return summary;
  }

  /**
   * Protected data is only deleted with the plugin name typed exactly. Data the host cannot fully delete (tables it
   * has no record of) is refused.
   */
  assertDeletable(summary: PluginDataSummary, confirmation: string | undefined): void {
    if (summary.storageUnknown) {
      throw new BadRequestException(
        `The host has no record of the tables of plugin ${summary.pluginName}, so it cannot delete its data`,
      );
    }
    if (summary.protected && confirmation !== summary.pluginName) {
      throw new BadRequestException(
        `The data of plugin ${summary.pluginName} is protected: confirm the delete with the plugin name`,
      );
    }
  }

  /**
   * Deletes the plugin's data: its recorded tables and storage bookkeeping (never another plugin's tables), the
   * readers with their assignments and the BLE endpoints under exactly the ids the summary counted, then its record.
   * Every part runs even when another fails; a failure is logged and reported as `complete: false`. Never throws.
   */
  async deleteData(summary: PluginDataSummary): Promise<PluginDataDeletion> {
    const target = summary[PLUGIN_DATA_TARGET];
    let complete = target !== undefined;
    if (!target) PluginDataService.logger.error(`No delete target for the data of "${summary.pluginId}"; kept it.`);
    const { ids, record } = target ?? { ids: [], record: null };
    let tables = 0;
    if (record?.storageRecorded && record.namespace) {
      const drop = await this.dropStorageOf(record);
      tables = drop.dropped;
      complete &&= drop.complete;
    }
    for (const id of ids) {
      try {
        await this.readers.deleteAllForPlugin(id);
      } catch (error) {
        complete = false;
        PluginDataService.logger.error(`Failed to delete the readers of plugin id ${id}`, error as Error);
      }
      try {
        await this.ble.deleteAllForPlugin(id);
      } catch (error) {
        complete = false;
        PluginDataService.logger.error(`Failed to delete the BLE endpoints of plugin id ${id}`, error as Error);
      }
    }
    if (complete && record) {
      try {
        await this.store().deleteRecord(record.pluginName);
      } catch (error) {
        PluginDataService.logger.error(`Failed to delete the data record of "${record.pluginName}"`, error as Error);
      }
    }
    return {
      pluginName: summary.pluginName,
      pluginId: summary.pluginId,
      tables,
      readers: summary.readers,
      bleEndpoints: summary.bleEndpoints,
      protected: summary.protected,
      complete,
    };
  }

  /**
   * Drops the recorded tables and storage bookkeeping of a plugin that is not installed. Refused entirely while an
   * installed plugin has the same storage namespace (`Demo` while `demo` is installed): the bookkeeping, and any table
   * the record names, would be that plugin's too.
   */
  private async dropStorageOf(record: PluginDataRecord): Promise<{ dropped: number; complete: boolean }> {
    try {
      const records = await this.store().listRecords();
      const installedNames = this.installedNames(this.installedManifests());
      if (
        installedNames.has(record.pluginName) ||
        sharesNamespace(record, this.installedNamespaces(installedNames, records))
      ) {
        PluginDataService.logger.error(
          `Left the storage of plugin "${record.pluginName}" in place: an installed plugin has its storage namespace ` +
            `"${record.namespace}".`,
        );
        return { dropped: 0, complete: false };
      }
      const drop = await this.store().dropRecordedStorage(record.pluginName, this.ownTableCheck(record, records));
      if (drop.skipped.length > 0) {
        PluginDataService.logger.warn(
          `Left the tables ${drop.skipped.join(', ')} recorded for plugin "${record.pluginName}" in place: they lie ` +
            `in the namespace of another plugin.`,
        );
      }
      return { dropped: drop.dropped.length, complete: true };
    } catch (error) {
      PluginDataService.logger.error(`Failed to drop the tables of plugin "${record.pluginName}"`, error as Error);
      return { dropped: 0, complete: false };
    }
  }

  /**
   * The plugin's current id and every id it may have had, less the ids another plugin holds. The recorded legacy ids
   * come from `records` when given (else from those loaded at boot), with the plugin's own `record` taking precedence.
   */
  private idsOf(
    pluginName: string,
    record: PluginDataRecord | null,
    manifest?: Pick<LoadedPluginManifest, 'pluginDirectory'>,
    records?: readonly PluginDataRecord[],
  ): string[] {
    if (typeof pluginName !== 'string') return [];
    const recorded = new Map(
      records ? records.map((other) => [other.pluginName, other.legacyPluginIds] as const) : recordedLegacyIdEntries(),
    );
    if (record) recorded.set(pluginName, record.legacyPluginIds);
    return [
      pluginIdOf(pluginName),
      ...pluginLegacyIds(
        { name: pluginName, pluginDirectory: manifest?.pluginDirectory },
        currentIdentityContext(recorded),
      ),
    ];
  }

  /**
   * A recorded table is dropped only when it lies in the plugin's own namespace and no other plugin's namespace (a
   * discovered or newly installed plugin's, or a recorded one's) claims it at least as long: `demo` never drops
   * `plugin_demo_extra_x` while `demo-extra` exists.
   */
  private ownTableCheck(record: PluginDataRecord, records: readonly PluginDataRecord[]): (table: string) => boolean {
    const own = record.namespace as string;
    const others = new Set<string>();
    const names = [
      ...PluginService.getDiscoveredPlugins().map((manifest) => manifest.name),
      ...pluginsInstalledInThisProcess(),
    ];
    for (const name of names) {
      if (typeof name !== 'string' || name === record.pluginName) continue;
      try {
        others.add(namespaceOf(name));
      } catch {
        // A name without a namespace claims nothing.
      }
    }
    for (const other of records) {
      if (other.pluginName !== record.pluginName && other.storageRecorded && other.namespace)
        others.add(other.namespace);
    }
    return (table) => {
      const inOwn =
        namespaceMatch(table, own) > 0 ||
        (record.legacyNamespace !== null && namespaceMatch(table, record.legacyNamespace) > 0);
      return inOwn && foreignNamespaceOf(table, own, others, record.legacyNamespace ?? undefined) === undefined;
    };
  }
}

function summarize(
  pluginName: string | null,
  ids: readonly string[],
  record: PluginDataRecord | null,
  counts: ReadonlyMap<string, PluginOwnedRowCounts>,
  installed: boolean,
  storageUnknown: boolean,
): PluginDataSummary {
  const rows = ids.reduce(
    (sum, id) => {
      const owned = counts.get(id) ?? NO_ROWS;
      return { readers: sum.readers + owned.readers, bleEndpoints: sum.bleEndpoints + owned.bleEndpoints };
    },
    { ...NO_ROWS },
  );
  const tables = record?.storageRecorded ? record.tables : [];
  const protection = record?.protection ?? null;
  return {
    pluginName,
    pluginId: pluginName ? pluginIdOf(pluginName) : ids[0],
    installed,
    tables,
    readers: rows.readers,
    bleEndpoints: rows.bleEndpoints,
    hasData: tables.length > 0 || rows.readers + rows.bleEndpoints > 0,
    protected: protection !== null && tables.length > 0,
    protectionReason: tables.length > 0 ? (protection?.reason ?? null) : null,
    storageUnknown,
    [PLUGIN_DATA_TARGET]: { ids: [...ids], record },
  };
}

/** A plugin without data of its own (a nameless manifest, or a second copy of an installed name). */
function emptySummary(pluginName: string | null, pluginId: string): PluginDataSummary {
  return { ...summarize(pluginName, [], null, new Map(), true, false), pluginId };
}

/** Whether the record's storage lies in one of `namespaces` (its own or its 1.x namespace). */
function sharesNamespace(record: PluginDataRecord, namespaces: ReadonlySet<string>): boolean {
  return [record.namespace, record.legacyNamespace].some(
    (namespace) => namespace !== null && namespaces.has(namespace),
  );
}
