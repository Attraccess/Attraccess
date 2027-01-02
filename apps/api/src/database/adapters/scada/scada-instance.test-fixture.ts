import {
  MqttServer,
  ReleaseDecisionCounter,
  Resource,
  ScadaFeed,
  ScadaPluginData,
} from '@attraccess/database-entities';
import type { DataSource } from 'typeorm';
import { ClusterService } from '../../../cluster/cluster.service';
import { TypeOrmMqttServerStore } from '../mqtt/typeorm-mqtt-server.store';
import { TypeOrmReleaseDecisionStore } from '../release-decisions/typeorm-release-decision.store';
import { SCADA_LEADER_LOCK_NAMESPACE } from './postgres-scada-leader-lock';
import { TypeOrmScadaFeedStore } from './typeorm-scada-feed.store';
import { TypeOrmScadaPluginDataStore } from './typeorm-scada-plugin-data.store';
import { TypeOrmScadaSnapshotStore } from './typeorm-scada-snapshot.store';
import { tryAdvisoryLock } from '../../postgres/postgres-advisory-lock';
import { LicenseError } from '../../../license/license.service';
import { licenseStub } from '../../../license/license-stub.test-fixture';
import { ScadaFeedManager } from '../../../scada/feed/scada-feed.manager';
import { ScadaPluginFeeds } from '../../../scada/plugin-data/scada-plugin-feeds';
import type { ScadaTiming } from '../../../scada/feed/scada-timing';
import { ScadaSnapshotService } from '../../../scada/snapshot/scada-snapshot.service';

export const FAST_TIMING: Partial<ScadaTiming> = {
  reconcileMs: 3_600_000,
  lockRetryMs: 100,
  coalesceMs: 150,
  statusHeartbeatMs: 200,
  reconnectMinMs: 100,
  reconnectMaxMs: 200,
  birthValuesDelayMs: 50,
};

export interface ScadaTestInstance {
  manager: ScadaFeedManager;
  cluster: ClusterService;
  feeds: TypeOrmScadaFeedStore;
  snapshots: ScadaSnapshotService;
  pluginData: TypeOrmScadaPluginDataStore;
  pluginFeeds: ScadaPluginFeeds;
}

export interface ScadaTestWorld {
  source: DataSource;
  databaseUrl: string;
  /** `failure`, when set, is thrown by the license check instead (a database that is away, say). */
  license: { valid: boolean; failure?: Error };
  activePlugins: Set<string>;
}

/** One API instance's SCADA feed on real PostgreSQL, wired as the module wires it. */
export function createScadaInstance(
  world: ScadaTestWorld,
  cluster = ClusterService.local(),
  timing: Partial<ScadaTiming> = {},
): ScadaTestInstance {
  const { source } = world;
  const feeds = new TypeOrmScadaFeedStore(source.getRepository(ScadaFeed));
  const pluginData = new TypeOrmScadaPluginDataStore(
    source.getRepository(ScadaPluginData),
    source.getRepository(Resource),
  );
  const maintenanceLicense = licenseStub().service;
  const snapshots = new ScadaSnapshotService(
    new TypeOrmScadaSnapshotStore(source.manager),
    new TypeOrmReleaseDecisionStore(source.getRepository(ReleaseDecisionCounter)),
    pluginData,
    { names: () => world.activePlugins },
    { getLive: async () => ({ meters: [] }) } as never,
    cluster,
    { getUrl: async () => 'https://attraccess.example' } as never,
    { get: () => ({ VERSION: '9.9.9' }) } as never,
    maintenanceLicense,
  );
  // `enc-<n>:<password>` stands for one of the many ciphertexts of a password.
  const encryption = {
    decrypt: (value: string) => value,
    decryptIfEncrypted: (value: string) => value.replace(/^enc-\d+:/, ''),
  } as never;
  const license = {
    verifyLicense: async () => {
      if (world.license.failure) throw world.license.failure;
      if (!world.license.valid) throw new LicenseError('no scada module');
      return {} as never;
    },
  } as never;
  const pluginFeeds = new ScadaPluginFeeds(feeds, encryption, license);
  const manager = new ScadaFeedManager(
    feeds,
    new TypeOrmMqttServerStore(source.getRepository(MqttServer)),
    {
      tryAcquire: (id, onLost) =>
        tryAdvisoryLock({ url: world.databaseUrl, ssl: 'off' }, [SCADA_LEADER_LOCK_NAMESPACE, id], onLost, 500),
    },
    snapshots,
    encryption,
    license,
    cluster,
    pluginData,
    pluginFeeds,
    { ...FAST_TIMING, ...timing },
  );
  return { manager, cluster, feeds, snapshots, pluginData, pluginFeeds };
}
