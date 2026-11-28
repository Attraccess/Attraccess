import type {
  ReleaseDecisionCounterRecord,
  ScadaFeedRecord,
  ScadaPluginDataRecord,
} from '@attraccess/application-models';
import { Inject, Injectable, Logger } from '@nestjs/common';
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
import { resourceMetrics } from './resource-metrics';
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

/** Reads the current state from the database and turns it into the metrics of the edge node and its devices. */
@Injectable()
export class ScadaSnapshotService {
  private readonly logger = new Logger('ScadaSnapshot');

  constructor(
    @Inject(SCADA_SNAPSHOT_STORE) private readonly store: ScadaSnapshotStore,
    @Inject(RELEASE_DECISION_STORE) private readonly decisions: ReleaseDecisionStore,
    @Inject(SCADA_PLUGIN_DATA_STORE) private readonly pluginData: ScadaPluginDataStore,
    @Inject(SCADA_ACTIVE_PLUGINS) private readonly activePlugins: ScadaActivePlugins,
    private readonly metering: ResourceMeteringService,
    private readonly cluster: ClusterService,
    private readonly settings: SettingsService,
    private readonly config: ConfigService,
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
    if (readers) {
      for (const reader of await this.store.readers()) {
        if (reader.kind === 'attractap' && dirty.readerIds.has(reader.id)) {
          reader.resourceIds.forEach((id) => resourceIds.add(id));
        }
      }
    }
    return this.read(settings, { resourceIds: [...resourceIds], readers, pluginDevices: dirty.pluginDevices });
  }

  private async read(settings: ScadaSnapshotSettings, scope: SnapshotScope): Promise<ScadaSnapshot> {
    const health = settings.categories.deviceHealth;
    const [rows, readerRows, stats, totals] = await Promise.all([
      this.store.resources(scope.resourceIds),
      this.store.readers(),
      this.store.stats(),
      this.decisions.totals(),
    ]);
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
    for (const row of rows) {
      const [current] = row.activeSessions;
      if (!current || row.meters.length === 0) continue;
      try {
        const values = new Map<number, number>();
        for (const meter of (await this.metering.getLive(row.id)).meters) {
          const own = meter.sessions.find((session) => session.usageId === current.id);
          if (own?.latestValue != null) values.set(meter.id, Number(own.latestValue));
        }
        result.set(row.id, values);
      } catch (error) {
        this.logger.warn(`Could not read the consumption of resource ${row.id}: ${(error as Error).message}`);
      }
    }
    return result;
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

  private async addPluginDevices(devices: ScadaSnapshot['devices'], settings: ScadaSnapshotSettings): Promise<void> {
    for (const record of await this.activeData({ devicesOnly: true })) {
      const metrics = pluginDeviceMetrics(record, settings);
      if (metrics.size > 0) devices.set(pluginDeviceId(record.pluginName, record.deviceKey as string), metrics);
    }
  }

  /** Only what plugins that run declared: a disabled or removed plugin's metrics leave the feed. */
  private async activeData(filter: { resourceIds?: number[]; devicesOnly?: boolean }) {
    const active = this.activePlugins.names();
    return (await this.pluginData.list(filter)).filter((record) => active.has(record.pluginName));
  }
}

function groupBy<T>(items: T[], key: (item: T) => number): Map<number, T[]> {
  const groups = new Map<number, T[]>();
  for (const item of items) {
    const group = groups.get(key(item));
    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }
  return groups;
}
