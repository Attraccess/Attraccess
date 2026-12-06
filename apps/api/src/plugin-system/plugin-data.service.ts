import { BadRequestException, Inject, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { PluginPermission } from '@attraccess/plugins-backend-sdk';
import { PluginBleService } from './ble/plugin-ble.service';
import {
  PLUGIN_DATA_STORE,
  type PluginDataRecord,
  type PluginDataStore,
  type PluginOwnedRowCounts,
} from './persistence/plugin-data-store.port';
import { packageNamesOf } from './plugin-identity-migration';
import { PluginMigrationService } from './plugin-migration.service';
import type { LoadedPluginManifest } from './plugin.manifest';
import { PluginService } from './plugin.service';
import { namespaceOf } from './plugin-storage/storage-compile';
import { foreignNamespaceOf, namespaceMatch } from './plugin-storage/storage-namespace';
import { PluginReadersService } from './readers/plugin-readers.service';
import { legacyPluginIdsOf, pluginIdOf } from './runtime/plugin-identity';
import { isPluginRemoved } from './runtime/removed-plugins';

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
}

/** The ids and the name whose data a delete covers. */
interface PluginDataTarget {
  readonly pluginName: string | null;
  readonly ids: readonly string[];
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
    // A second copy of an installed plugin name (a refused 1.x copy next to its 2.0 build): the data is the other
    // copy's, so removing this one has none to keep or delete.
    if (manifest.id !== pluginIdOf(manifest.name)) {
      return summarize(manifest.name, [], null, new Map(), true, false);
    }
    const [record, counts] = await Promise.all([
      this.store().findRecord(manifest.name),
      this.store().countRowsByPluginId(),
    ]);
    const ids = this.idsOf(manifest.name, record, manifest);
    const storageUnknown =
      PluginService.isPluginRefused(manifest) &&
      (manifest.permissions ?? []).includes(PluginPermission.PLUGIN_STORAGE) &&
      !record?.storageRecorded;
    return summarize(manifest.name, ids, record, counts, true, storageUnknown);
  }

  /**
   * The data of plugins that are not installed: recorded storage, and readers or BLE endpoints whose id belongs to no
   * installed plugin. Rows whose id matches no record are listed by id. A plugin removed in this process counts as
   * not installed although discovery still lists it until the restart: its data is listed right after the removal.
   */
  async listRemoved(): Promise<PluginDataSummary[]> {
    const [records, counts] = await Promise.all([this.store().listRecords(), this.store().countRowsByPluginId()]);
    const installed = PluginService.getDiscoveredPlugins().filter((manifest) => !isPluginRemoved(manifest.id));
    const installedNames = new Set(installed.map((manifest) => manifest.name));
    const claimed = new Set<string>();
    for (const manifest of installed) {
      claimed.add(manifest.id);
      for (const id of this.idsOf(manifest.name, records.find((r) => r.pluginName === manifest.name) ?? null))
        claimed.add(id);
    }
    const removed: PluginDataSummary[] = [];
    for (const record of records) {
      if (installedNames.has(record.pluginName)) continue;
      const ids = this.idsOf(record.pluginName, record).filter((id) => !claimed.has(id));
      ids.forEach((id) => claimed.add(id));
      const summary = summarize(record.pluginName, ids, record, counts, false, false);
      if (summary.hasData) removed.push(summary);
    }
    for (const [id, rows] of counts) {
      if (claimed.has(id) || rows.readers + rows.bleEndpoints === 0) continue;
      removed.push(summarize(null, [id], null, counts, false, false));
    }
    return removed;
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
   * Deletes the plugin's data: its recorded tables and storage bookkeeping (never another plugin's tables), its
   * readers with their assignments and its BLE endpoints, then its record. Every part runs even when another fails;
   * a failure is logged and reported as `complete: false`.
   */
  async deleteData(summary: PluginDataSummary): Promise<PluginDataDeletion> {
    const target = await this.targetOf(summary);
    let complete = true;
    let tables = 0;
    const record = target.pluginName ? await this.store().findRecord(target.pluginName) : null;
    if (record?.storageRecorded && record.namespace) {
      try {
        const drop = await this.store().dropRecordedStorage(record.pluginName, await this.ownTableCheck(record));
        tables = drop.dropped.length;
        if (drop.skipped.length > 0) {
          PluginDataService.logger.warn(
            `Left the tables ${drop.skipped.join(', ')} recorded for plugin "${record.pluginName}" in place: they lie ` +
              `in the namespace of another plugin.`,
          );
        }
      } catch (error) {
        complete = false;
        PluginDataService.logger.error(`Failed to drop the tables of plugin "${record.pluginName}"`, error as Error);
      }
    }
    for (const id of target.ids) {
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
    if (complete && target.pluginName && record) {
      try {
        await this.store().deleteRecord(target.pluginName);
      } catch (error) {
        PluginDataService.logger.error(`Failed to delete the data record of "${target.pluginName}"`, error as Error);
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

  private async targetOf(summary: PluginDataSummary): Promise<PluginDataTarget> {
    if (!summary.pluginName) return { pluginName: null, ids: [summary.pluginId] };
    const record = await this.store().findRecord(summary.pluginName);
    const manifest = PluginService.getDiscoveredPlugins().find((candidate) => candidate.name === summary.pluginName);
    return { pluginName: summary.pluginName, ids: this.idsOf(summary.pluginName, record, manifest) };
  }

  /** The plugin's current id and every id it may have had. */
  private idsOf(
    pluginName: string,
    record: PluginDataRecord | null,
    manifest?: Pick<LoadedPluginManifest, 'pluginDirectory'>,
  ): string[] {
    return [
      pluginIdOf(pluginName),
      ...legacyPluginIdsOf({
        name: pluginName,
        pluginDirectory: manifest?.pluginDirectory,
        packageNames: manifest?.pluginDirectory ? packageNamesOf(manifest) : [],
        recordedIds: record?.legacyPluginIds,
      }),
    ];
  }

  /**
   * A recorded table is dropped only when it lies in the plugin's own namespace and no other plugin's namespace (an
   * installed plugin's, or a recorded one's) claims it at least as long: `demo` never drops `plugin_demo_extra_x`
   * while `demo-extra` exists.
   */
  private async ownTableCheck(record: PluginDataRecord): Promise<(table: string) => boolean> {
    const own = record.namespace as string;
    const others = new Set<string>();
    for (const manifest of PluginService.getDiscoveredPlugins()) {
      if (manifest.name === record.pluginName) continue;
      try {
        others.add(namespaceOf(manifest.name));
      } catch {
        // A name without a namespace claims nothing.
      }
    }
    for (const other of await this.store().listRecords()) {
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
  };
}
