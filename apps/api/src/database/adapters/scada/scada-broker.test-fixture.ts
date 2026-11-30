import { MqttServer, Resource, ResourceUsage, User } from '@attraccess/database-entities';
import { ResourceType, ResourceUsageAction } from '@attraccess/application-models';
import Redis from 'ioredis';
import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';
import type { DataSource } from 'typeorm';
import { ClusterService } from '../../../cluster/cluster.service';
import { createScadaInstance, type ScadaTestInstance, type ScadaTestWorld } from './scada-instance.test-fixture';
import {
  closeTestDataSource,
  createTestDataSource,
  createTestDatabaseLocation,
} from '../../../test-utils/test-database';
import type { TestDatabaseLocation } from '../../../test-utils/test-database';
import { defaultFeedSettings } from '../../../scada/config/scada-feed-defaults';
import type { ScadaTiming } from '../../../scada/feed/scada-timing';
import { CuttableProxy, ScadaHost, type Received } from '../../../scada/testing/scada-host.test-fixture';

export const GROUP = 'Plant';
export const NODE = 'attraccess-test';

/** What the edge node publishes; commands on the group's topics come from the host itself. */
const EDGE_TYPES = new Set(['NBIRTH', 'NDEATH', 'NDATA', 'DBIRTH', 'DDEATH', 'DDATA']);
const QOS_0_TYPES = new Set(['NBIRTH', 'NDATA', 'DBIRTH', 'DDATA']);
const CLOCK_SLACK_MS = 10_000;

export const expectTypes = (message: Received, catalogue: Record<string, { type: string }>) => {
  for (const metric of message.metrics.values()) {
    const key = metric.name.replace(/Meter\/\d+\//, 'Meter/<meterId>/');
    expect([key, metric.type]).toEqual([key, catalogue[key]?.type]);
  }
};

/**
 * Between two NBIRTHs every message but the NDEATH carries the next sequence number, modulo 256: DBIRTHs and DDEATHs
 * of a rebirth or a metric set change included. An NBIRTH starts again at 0.
 */
export function expectSeqContinuity(messages: Received[]): void {
  let expected: number | null = null;
  const steps = messages
    .filter((message) => EDGE_TYPES.has(message.type) && message.type !== 'NDEATH')
    .map((message) => {
      const step = `${message.type} ${message.device ?? ''}`.trim();
      if (message.type === 'NBIRTH') {
        expected = 1;
        return [step, message.seq, 0];
      }
      const wanted = expected;
      if (expected !== null) expected = (expected + 1) % 256;
      return [step, message.seq, wanted];
    });
  // Each row is [message, seq, expected seq]; a message before any NBIRTH expects null and fails.
  expect(steps).toEqual(steps.map(([step, , wanted]) => [step, wanted, wanted]));
}

/**
 * Every payload and every metric carries a UTC millisecond timestamp. A payload's is within ±10 s of its arrival,
 * except a Will's: the broker sends the NDEATH that was built when the session connected.
 */
export function expectTimestamps(messages: Received[], since: number): void {
  for (const message of messages.filter((candidate) => EDGE_TYPES.has(candidate.type))) {
    const what = `${message.type} ${message.device ?? ''}`;
    expect([what, message.timestamp]).toEqual([what, expect.any(Number)]);
    const timestamp = message.timestamp ?? Number.NaN;
    const earliest = message.type === 'NDEATH' ? since - CLOCK_SLACK_MS : message.receivedAt - CLOCK_SLACK_MS;
    expect([what, earliest <= timestamp]).toEqual([what, true]);
    expect([what, timestamp <= message.receivedAt + CLOCK_SLACK_MS]).toEqual([what, true]);
    for (const metric of message.metrics.values()) {
      expect([what, metric.name, metric.timestamp]).toEqual([what, metric.name, expect.any(Number)]);
    }
  }
}

/** Births and data are QoS 0 (the host subscribes with QoS 1, so a message arrives with the QoS it was sent with). */
export function expectQos0(messages: Received[]): void {
  const wrong = messages
    .filter((message) => QOS_0_TYPES.has(message.type) && message.qos !== 0)
    .map((message) => `${message.type} ${message.device ?? ''} qos ${message.qos}`);
  expect(wrong).toEqual([]);
}

export interface ScadaBrokerTest {
  source: DataSource;
  host: ScadaHost;
  proxy: CuttableProxy;
  world: ScadaTestWorld;
  serverId: number;
  resourceId: number;
  userId: number;
  /** One more API instance; its feed starts as the module starts it. */
  start(cluster?: ClusterService, timing?: Partial<ScadaTiming>): ScadaTestInstance;
  enable(instance: ScadaTestInstance, changes?: Partial<ReturnType<typeof defaultFeedSettings>>): Promise<void>;
  /** The births of one session: NBIRTH and the DBIRTHs that follow it, in the order asked for. */
  births(devices: string[]): Promise<{ node: Received; born: Received[] }>;
  startSession(): Promise<ResourceUsage>;
  /** A cluster over a real Valkey, as several API instances share it. */
  valkeyCluster(name: string): Promise<ClusterService>;
}

/**
 * A real broker (mosquitto) and Valkey for the file, and per test a fresh database with a user, a resource and an
 * MQTT server behind a proxy that can cut the network. After every test, every message the host received is checked
 * for sequence numbers, timestamps and QoS.
 */
export function useScadaBroker(): ScadaBrokerTest {
  let broker: StartedTestContainer;
  let valkey: StartedTestContainer;
  let location: TestDatabaseLocation;
  let startedAt = 0;
  const instances: ScadaTestInstance[] = [];
  const clients: Redis[] = [];
  const brokerUrl = () => `mqtt://${broker.getHost()}:${broker.getMappedPort(1883)}`;

  const test = {
    start(cluster?: ClusterService, timing?: Partial<ScadaTiming>) {
      const instance = createScadaInstance(test.world, cluster, timing);
      instances.push(instance);
      instance.manager.onApplicationBootstrap();
      return instance;
    },
    async enable(instance, changes = {}) {
      await instance.feeds.saveSettings(
        test.serverId,
        { ...defaultFeedSettings(NODE), enabled: true, groupId: GROUP, ...changes },
        'secret',
      );
      await instance.manager.configChanged();
    },
    async births(devices) {
      const node = await test.host.next('NBIRTH');
      const born = await test.host.all(devices.map((device) => ['DBIRTH', device]));
      return { node, born };
    },
    startSession() {
      return test.source.getRepository(ResourceUsage).save({
        resourceId: test.resourceId,
        userId: test.userId,
        usageAction: ResourceUsageAction.Usage,
        isFinalized: true,
      });
    },
    async valkeyCluster(name) {
      const client = new Redis(valkey.getMappedPort(6379), valkey.getHost());
      clients.push(client);
      const cluster = new ClusterService(client, {
        instanceName: name,
        timing: { heartbeatEveryMs: 200, sweepEveryMs: 200, deadlineSweepEveryMs: 50 },
      });
      cluster.onModuleInit();
      await (cluster.bus as unknown as { whenSubscribed(): Promise<void> }).whenSubscribed();
      return cluster;
    },
  } as ScadaBrokerTest;

  beforeAll(async () => {
    [broker, valkey] = await Promise.all([
      new GenericContainer('eclipse-mosquitto:2')
        .withCopyContentToContainer([
          { content: 'listener 1883\nallow_anonymous true\n', target: '/mosquitto/config/mosquitto.conf' },
        ])
        .withExposedPorts(1883)
        .withWaitStrategy(Wait.forLogMessage(/mosquitto version .* running/))
        .start(),
      new GenericContainer('valkey/valkey:9-alpine').withExposedPorts(6379).start(),
    ]);
  });

  afterAll(async () => {
    await broker?.stop();
    await valkey?.stop();
  });

  beforeEach(async () => {
    startedAt = Date.now();
    location = await createTestDatabaseLocation();
    const source = await createTestDataSource({ location: location.location });
    test.source = source;
    test.proxy = await CuttableProxy.start(broker.getHost(), broker.getMappedPort(1883));
    test.world = { source, databaseUrl: location.location, license: { valid: true }, activePlugins: new Set() };
    test.host = await ScadaHost.connect(brokerUrl(), GROUP);
    test.userId = (
      await source.getRepository(User).save({
        username: 'zed.secretuser',
        email: 'zed@secret.example',
        firstName: 'Zebulon',
        lastName: 'Quixote',
      })
    ).id;
    test.resourceId = (await source.getRepository(Resource).save({ name: 'Laser', type: ResourceType.Machine })).id;
    test.serverId = (
      await source.getRepository(MqttServer).save({ name: 'Broker', host: '127.0.0.1', port: test.proxy.port })
    ).id;
  });

  afterEach(async () => {
    try {
      expectSeqContinuity(test.host.messages);
      expectTimestamps(test.host.messages, startedAt);
      expectQos0(test.host.messages);
    } finally {
      for (const instance of instances.splice(0)) {
        await instance.manager.beforeApplicationShutdown();
        await instance.cluster.onApplicationShutdown();
      }
      clients.splice(0).forEach((client) => client.disconnect());
      await test.host.close();
      await test.proxy.close();
      await closeTestDataSource(test.source);
      await location.remove();
    }
  });

  return test;
}
