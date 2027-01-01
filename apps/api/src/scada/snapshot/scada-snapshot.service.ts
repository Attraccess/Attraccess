import type {
  ReleaseDecisionCounterRecord,
  ScadaFeedRecord,
  ScadaPluginDataRecord,
} from '@attraccess/application-models';
import { LicenseService } from '../../license/license.service';
import { isMaintenanceLicensed } from '../../resources/maintenances/maintenance-license';
import { Inject, Injectable, Optional, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClusterService } from '../../cluster/cluster.service';
import type { AppConfigType } from '../../config/app.config';
import {
  RELEASE_DECISION_STORE,
  type ReleaseDecisionStore,
} from '../../resources/release-decisions/release-decision-store.port';
import { ResourceMeteringService } from '../../resources/metering/resource-metering.service';
import { SettingsService } from '../../settings/settings.service';
import {
  pluginDeviceId,
  pluginReaderDeviceId,
  PLUGIN_DEVICE_PREFIX,
  READER_DEVICE_PREFIX,
  readerDeviceId,
  RESOURCE_DEVICE_PREFIX,
  resourceDeviceId,
} from '../catalogue/device-ids';
import { SCADA_PLUGIN_DATA_STORE, type ScadaPluginDataStore } from '../plugin-data/scada-plugin-data-store.port';
import { SCADA_ACTIVE_PLUGINS, type ScadaActivePlugins } from '../plugin-data/scada-active-plugins';
import { nodeMetrics } from './node-metrics';
import { publishedPerson } from './person';
import { pluginDeviceMetrics, readerMetrics } from './device-metrics';
import { resourceMetrics, withEarlierConsumption } from './resource-metrics';
import { pluginIncluded } from './plugin-metrics';
import type { ScadaPublishOptions } from './metric-writer';
import {
  SCADA_SNAPSHOT_STORE,
  type ScadaReaderRow,
  type ScadaResourceRow,
  type ScadaSnapshotStore,
} from './scada-snapshot-store.port';
import type { ScadaDirty, ScadaSnapshot, ScadaSnapshotSource } from './scada-snapshot.types';

/** What the snapshot of one feed depends on: its categories, its privacy setting and its pseudonym secret. */
export type ScadaSnapshotSettings = ScadaPublishOptions & Pick<ScadaFeedRecord, 'pseudonymSecret'>;

interface SnapshotScope {
  /** Undefined reads every resource. */
  resourceIds?: number[];
  readers: boolean;
  pluginDevices: boolean;
}

/** Resources whose live consumption is read at the same time: each read is a few queries. */
const CONSUMPTION_READS_AT_ONCE = 8;
/** Conflicts already warned about; past this many the memory starts over, so a warning may come again. */
const MAX_REMEMBERED_CONFLICTS = 1000;

/** Reads the current state from the database and turns it into the metrics of the edge node and its devices. */
@Injectable()
export class ScadaSnapshotService {
  private readonly logger = new Logger('ScadaSnapshot');
  /** Each plugin id conflict is logged once, not on every snapshot. */
  private readonly warnedConflicts = new Set<string>();

  constructor(
    @Inject(SCADA_SNAPSHOT_STORE) private readonly store: ScadaSnapshotStore,
    @Inject(RELEASE_DECISION_STORE) private readonly decisions: ReleaseDecisionStore,
    @Inject(SCADA_PLUGIN_DATA_STORE) private readonly pluginData: ScadaPluginDataStore,
    @Inject(SCADA_ACTIVE_PLUGINS) private readonly activePlugins: ScadaActivePlugins,
    private readonly metering: ResourceMeteringService,
    private readonly cluster: ClusterService,
    private readonly settings: SettingsService,
    private readonly config: ConfigService,
    @Optional() private readonly license?: LicenseService,
  ) {}

  source(settings: ScadaSnapshotSettings): ScadaSnapshotSource {
    return {
      full: () => this.read(settings, { readers: true, pluginDevices: true }),
      partial: (dirty) => this.partial(settings, dirty),
    };
  }

  private async partial(settings: ScadaSnapshotSettings, dirty: ScadaDirty): Promise<ScadaSnapshot> {
    if (dirty.all) return this.read(settings, { readers: true, pluginDevices: true });
    const resourceIds = new Set(dirty.resourceIds);
    const readers = dirty.readerIds.size > 0;
    // A reader going on or offline changes the reader counts of its resources.
    const readerRows = readers ? await this.store.readers() : undefined;
    for (const reader of readerRows ?? []) {
      if (reader.kind === 'attractap' && dirty.readerIds.has(reader.id)) {
        reader.resourceIds.forEach((id) => resourceIds.add(id));
      }
    }
    return this.read(
      settings,
      { resourceIds: [...resourceIds], readers, pluginDevices: dirty.pluginDevices },
      readerRows,
    );
  }

  /** `loadedReaders`: the readers the caller already read for this snapshot. */
  private async read(
    settings: ScadaSnapshotSettings,
    scope: SnapshotScope,
    loadedReaders?: ScadaReaderRow[],
  ): Promise<ScadaSnapshot> {
    const health = settings.categories.deviceHealth;
    const [rows, readerRows, stats, totals] = await Promise.all([
      this.store.resources(scope.resourceIds),
      loadedReaders ?? this.store.readers(),
      this.store.stats(),
      this.decisions.totals(),
    ]);
    if (this.license && !(await isMaintenanceLicensed(this.license))) {
      for (const row of rows) Object.assign(row, { maintenance: null, openMaintenanceRequests: 0 });
    }
    const online = await this.onlineReaders(readerRows);
    const devices: ScadaSnapshot['devices'] = new Map();
    const completePrefixes: string[] = [];

    await this.addResources(devices, settings, rows, readerRows, online);
    if (scope.resourceIds) {
      for (const id of scope.resourceIds) {
        if (!devices.has(resourceDeviceId(id))) devices.set(resourceDeviceId(id), null);
      }
    } else {
      completePrefixes.push(RESOURCE_DEVICE_PREFIX);
    }

    if (scope.readers) {
      completePrefixes.push(READER_DEVICE_PREFIX);
      if (health) this.addReaders(devices, settings, readerRows, online);
    }
    if (scope.pluginDevices) {
      completePrefixes.push(PLUGIN_DEVICE_PREFIX);
      await this.addPluginDevices(devices, settings);
    }

    const node = nodeMetrics(
      {
        version: this.config.get<AppConfigType>('app')?.VERSION ?? '0.0.0-dev',
        instanceUrl: (await this.settings.getUrl()) ?? '',
        ...stats,
        readersOnline: online.size,
        released: totals,
      },
      settings,
    );
    return { node, devices, completePrefixes };
  }

  /** Cluster-wide: whichever API instance holds a reader's connection. */
  private async onlineReaders(readers: ScadaReaderRow[]): Promise<Set<number>> {
    const attractaps = readers.filter((reader) => reader.kind === 'attractap');
    const held = await Promise.all(
      attractaps.map(async (reader) => ((await this.cluster.presence.holders(reader.id)).length ? reader.id : null)),
    );
    return new Set(held.filter((id): id is number => id !== null));
  }

  private async addResources(
    devices: ScadaSnapshot['devices'],
    settings: ScadaSnapshotSettings,
    rows: ScadaResourceRow[],
    readers: ScadaReaderRow[],
    online: Set<number>,
  ): Promise<void> {
    if (rows.length === 0) return;
    const ids = rows.map((row) => row.id);
    const [counters, pluginData, consumption] = await Promise.all([
      settings.categories.releaseDecisions ? this.decisions.list(ids) : Promise.resolve([]),
      this.activeData({ resourceIds: ids }),
      this.sessionConsumption(settings, rows),
    ]);
    const countersOf = groupBy<ReleaseDecisionCounterRecord>(counters, (counter) => counter.resourceId);
    const dataOf = groupBy<ScadaPluginDataRecord>(pluginData, (record) => record.resourceId as number);
    const userIds = rows.flatMap((row) => [
      row.activeSessions[0]?.userId,
      row.lastSession?.userId,
      ...(countersOf.get(row.id) ?? []).map((counter) => counter.lastUserId),
    ]);
    const person = publishedPerson(
      settings.personalData,
      settings.pseudonymSecret,
      await this.store.userNames([...new Set(userIds.filter((id): id is number => id != null))]),
    );

    for (const row of rows) {
      const assigned = readers.filter((reader) => reader.resourceIds.includes(row.id));
      const input = {
        row,
        counters: countersOf.get(row.id) ?? [],
        sessionConsumption: consumption.get(row.id) ?? new Map<number, number>(),
        readers: {
          total: assigned.length,
          online: assigned.filter((reader) => reader.kind === 'attractap' && online.has(reader.id)).length,
        },
        pluginData: dataOf.get(row.id) ?? [],
        person,
        onNameConflict: (name: string, pluginNames: string[]) =>
          this.warnConflict(
            `metric ${name} of ${row.id}`,
            `the metric ${name} of ${resourceDeviceId(row.id)}`,
            pluginNames,
          ),
      };
      devices.set(resourceDeviceId(row.id), resourceMetrics(input, settings));
    }
  }

  /** The live consumption of each resource's newest session, as the web shows it (shares of a shared meter). */
  private async sessionConsumption(
    settings: ScadaSnapshotSettings,
    rows: ScadaResourceRow[],
  ): Promise<Map<number, Map<number, number>>> {
    const result = new Map<number, Map<number, number>>();
    if (!settings.categories.meters) return result;
    const pending = rows.filter((row) => row.activeSessions.length > 0 && row.meters.length > 0);
    // A few at a time: one after the other, a workshop with many machines in use would take a second per snapshot.
    const worker = async () => {
      for (let row = pending.shift(); row; row = pending.shift()) {
        const values = await this.liveConsumption(row);
        if (values) result.set(row.id, values);
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONSUMPTION_READS_AT_ONCE, pending.length) }, worker));
    return result;
  }

  /** Per meter, what the resource's newest running session consumed so far; undefined when it cannot be read. */
  private async liveConsumption(row: ScadaResourceRow): Promise<Map<number, number> | undefined> {
    const [current] = row.activeSessions;
    if (!current) return undefined;
    try {
      const values = new Map<number, number>();
      for (const meter of (await this.metering.getLive(row.id)).meters) {
        const own = meter.sessions.find((session) => session.usageId === current.usageId);
        if (own?.latestValue != null) {
          values.set(meter.id, withEarlierConsumption(own.latestValue, current.earlierConsumption[meter.id]));
        }
      }
      return values;
    } catch (error) {
      this.logger.warn(`Could not read the consumption of resource ${row.id}: ${(error as Error).message}`);
      return undefined;
    }
  }

  private addReaders(
    devices: ScadaSnapshot['devices'],
    settings: ScadaSnapshotSettings,
    readers: ScadaReaderRow[],
    online: Set<number>,
  ): void {
    for (const reader of readers) {
      const attractap = reader.kind === 'attractap';
      devices.set(
        attractap ? readerDeviceId(reader.id) : pluginReaderDeviceId(reader.id),
        readerMetrics(reader, attractap ? online.has(reader.id) : null, settings),
      );
    }
  }

  /**
   * Plugin names and device keys may contain `-`: plugin `wago-cc100` with key `7` and plugin `wago` with key
   * `cc100-7` are both `plugin-wago-cc100-7`. Such a device is published for neither plugin, so one plugin can never
   * replace another's device.
   */
  private async addPluginDevices(devices: ScadaSnapshot['devices'], settings: ScadaSnapshotSettings): Promise<void> {
    // Only what would be published: a plugin that is off blocks nobody.
    const published = (await this.activeData({ devicesOnly: true })).filter((record) =>
      pluginIncluded(record, settings),
    );
    const byId = groupBy<ScadaPluginDataRecord, string>(published, (record) =>
      pluginDeviceId(record.pluginName, record.deviceKey as string),
    );
    for (const [id, records] of byId) {
      if (records.length > 1) {
        this.warnConflict(`device ${id}`, `the device ${id}`, [...new Set(records.map((r) => r.pluginName))].sort());
        continue;
      }
      const metrics = pluginDeviceMetrics(records[0], settings);
      if (metrics.size > 0) devices.set(id, metrics);
    }
  }

  private warnConflict(key: string, what: string, pluginNames: string[]): void {
    const remembered = `${key}|${pluginNames.join('|')}`;
    if (this.warnedConflicts.has(remembered)) return;
    if (this.warnedConflicts.size >= MAX_REMEMBERED_CONFLICTS) this.warnedConflicts.clear();
    this.warnedConflicts.add(remembered);
    this.logger.warn(
      `The plugins ${pluginNames.join(', ')} all declare ${what}: it is left out of the SCADA feed until one of ` +
        'them renames it',
    );
  }

  /** Only what plugins that run declared: a disabled or removed plugin's metrics leave the feed. */
  private async activeData(filter: { resourceIds?: number[]; devicesOnly?: boolean }) {
    const active = this.activePlugins.names();
    return (await this.pluginData.list(filter)).filter((record) => active.has(record.pluginName));
  }
}

function groupBy<T, K = number>(items: T[], key: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const group = groups.get(key(item));
    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }
  return groups;
}
