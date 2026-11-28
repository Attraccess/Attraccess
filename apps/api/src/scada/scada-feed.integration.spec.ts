import { Attractap, MqttServer, Resource, ResourceMeter, ResourceUsage, User } from '@attraccess/database-entities';
import { ResourceType, ResourceUsageAction, ScadaPersonalData } from '@attraccess/application-models';
import Redis from 'ioredis';
import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';
import type { DataSource } from 'typeorm';
import { ClusterService } from '../cluster/cluster.service';
import { closeTestDataSource, createTestDataSource, createTestDatabaseLocation } from '../test-utils/test-database';
import type { TestDatabaseLocation } from '../test-utils/test-database';
import { READER_METRICS, RESOURCE_METRICS, NODE_METRICS } from './catalogue/scada-catalogue';
import { allCategories, defaultFeedSettings } from './config/scada-feed-defaults';
import {
  createScadaInstance,
  type ScadaTestInstance,
  type ScadaTestWorld,
} from '../database/adapters/scada/scada-instance.test-fixture';
import {
  CuttableProxy,
  eventually,
  rebirthCommand,
  ScadaHost,
  sleep,
  type Received,
} from './testing/scada-host.test-fixture';

jest.setTimeout(120_000);

const GROUP = 'Plant';
const NODE = 'attraccess-test';

const expectTypes = (message: Received, catalogue: Record<string, { type: string }>) => {
  for (const metric of message.metrics.values()) {
    const key = metric.name.replace(/Meter\/\d+\//, 'Meter/<meterId>/');
    expect([key, metric.type]).toEqual([key, catalogue[key]?.type]);
  }
};

/**
 * Sparkplug B compliance against a real broker (mosquitto) and database: topics, types, sequence numbers, birth
 * completeness, the Will, rebirth, the primary host, device lifecycle and the single publisher among instances.
 */
describe('SCADA feed on a real broker', () => {
  let broker: StartedTestContainer;
  let valkey: StartedTestContainer;
  let location: TestDatabaseLocation;
  let source: DataSource;
  let proxy: CuttableProxy;
  let host: ScadaHost;
  let world: ScadaTestWorld;
  let serverId: number;
  let resourceId: number;
  let userId: number;
  const instances: ScadaTestInstance[] = [];
  const clients: Redis[] = [];

  const brokerUrl = () => `mqtt://${broker.getHost()}:${broker.getMappedPort(1883)}`;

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
    location = await createTestDatabaseLocation();
    source = await createTestDataSource({ location: location.location });
    proxy = await CuttableProxy.start(broker.getHost(), broker.getMappedPort(1883));
    world = { source, databaseUrl: location.location, license: { valid: true }, activePlugins: new Set() };
    host = await ScadaHost.connect(brokerUrl(), GROUP);
    userId = (
      await source.getRepository(User).save({
        username: 'zed.secretuser',
        email: 'zed@secret.example',
        firstName: 'Zebulon',
        lastName: 'Quixote',
      })
    ).id;
    resourceId = (await source.getRepository(Resource).save({ name: 'Laser', type: ResourceType.Machine })).id;
    serverId = (await source.getRepository(MqttServer).save({ name: 'Broker', host: '127.0.0.1', port: proxy.port }))
      .id;
  });

  afterEach(async () => {
    for (const instance of instances.splice(0)) {
      await instance.manager.beforeApplicationShutdown();
      await instance.cluster.onApplicationShutdown();
    }
    clients.splice(0).forEach((client) => client.disconnect());
    await host.close();
    await proxy.close();
    await closeTestDataSource(source);
    await location.remove();
  });

  const start = (cluster?: ClusterService) => {
    const instance = createScadaInstance(world, cluster);
    instances.push(instance);
    instance.manager.onApplicationBootstrap();
    return instance;
  };

  const enable = async (instance: ScadaTestInstance, changes: Partial<ReturnType<typeof defaultFeedSettings>> = {}) => {
    await instance.feeds.saveSettings(
      serverId,
      { ...defaultFeedSettings(NODE), enabled: true, groupId: GROUP, ...changes },
      'secret',
    );
    await instance.manager.configChanged();
  };

  /** The births of one session: NBIRTH and the DBIRTHs that follow it. */
  const births = async (devices: string[]) => {
    const node = await host.next('NBIRTH');
    const born: Received[] = [];
    for (const device of devices) born.push(await host.next('DBIRTH', device));
    return { node, born };
  };

  const startSession = async () =>
    source.getRepository(ResourceUsage).save({
      resourceId,
      userId,
      usageAction: ResourceUsageAction.Usage,
      isFinalized: true,
    });

  const valkeyCluster = async (name: string) => {
    const client = new Redis(valkey.getMappedPort(6379), valkey.getHost());
    clients.push(client);
    const cluster = new ClusterService(client, {
      instanceName: name,
      timing: { heartbeatEveryMs: 200, sweepEveryMs: 200, deadlineSweepEveryMs: 50 },
    });
    cluster.onModuleInit();
    await (cluster.bus as unknown as { whenSubscribed(): Promise<void> }).whenSubscribed();
    return cluster;
  };

  it('births the node and every device with all metrics, then sends only changes in sequence', async () => {
    const instance = start();
    await enable(instance);
    const device = `resource-${resourceId}`;
    const { node, born } = await births([device]);

    expect(node.topic).toBe(`spBv1.0/${GROUP}/NBIRTH/${NODE}`);
    expect(node.seq).toBe(0);
    expect(node.retain).toBe(false);
    expect(node.metrics.get('bdSeq')).toEqual({ name: 'bdSeq', type: 'Int64', value: 0 });
    expect(node.metrics.get('Node Control/Rebirth')?.value).toBe(false);
    expect([...node.metrics.keys()].sort()).toEqual(Object.keys(NODE_METRICS).sort());
    expectTypes(node, NODE_METRICS);
    expect(node.metrics.get('Info/Version')?.value).toBe('9.9.9');
    expect(node.metrics.get('Stats/Resources')?.value).toBe(1);

    const [birth] = born;
    expect(birth.seq).toBe(1);
    expect([...birth.metrics.keys()].sort()).toEqual(
      Object.entries(RESOURCE_METRICS)
        .filter(([name, metric]) => !metric.personal && !name.includes('<meterId>'))
        .map(([name]) => name)
        .sort(),
    );
    expectTypes(birth, RESOURCE_METRICS);
    expect(birth.metrics.get('Info/Name')?.value).toBe('Laser');
    expect(birth.metrics.get('Info/Id')?.value).toBe(resourceId);
    expect(birth.metrics.get('State/Status')?.value).toBe('free');
    expect(birth.metrics.get('Session/StartedAt')?.value).toBeNull();

    host.skip();
    const session = await startSession();
    const changedAt = Date.now();
    // Two signals within the coalescing window are one message.
    instance.manager.changed({ kind: 'resource', ids: [resourceId] });
    instance.manager.changed({ kind: 'resource', ids: [resourceId] });
    const nodeData = await host.next('NDATA');
    const data = await host.next('DDATA', device);
    expect(Date.now() - changedAt).toBeLessThan(1_500);
    expect(nodeData.seq).toBe(2);
    expect(data.seq).toBe(3);
    expect(nodeData.metrics.get('Stats/ActiveSessions')?.value).toBe(1);
    expect(data.metrics.get('State/Status')?.value).toBe('in_use');
    expect(data.metrics.get('Session/Id')?.value).toBe(session.id);
    expect(data.metrics.has('Info/Name')).toBe(false);
    for (const name of data.metrics.keys()) expect(birth.metrics.has(name)).toBe(true);
    await sleep(500);
    expect(host.unread).toEqual([]);

    // Nothing of the user is on the wire while personal data is off.
    for (const message of host.messages) {
      for (const secret of ['zed.secretuser', 'zed@secret.example', 'Zebulon', 'Quixote']) {
        expect(message.raw.includes(secret)).toBe(false);
      }
      expect([...message.metrics.keys()].filter((name) => name.endsWith('User'))).toEqual([]);
    }
  });

  it('publishes the name once personal data is switched on, after an NDEATH and a new session', async () => {
    const instance = start();
    await enable(instance);
    await births([`resource-${resourceId}`]);
    await startSession();
    host.skip();

    await enable(instance, { personalData: ScadaPersonalData.NAME });

    const death = await host.next('NDEATH');
    expect(death.metrics.get('bdSeq')?.value).toBe(0);
    const { node, born } = await births([`resource-${resourceId}`]);
    expect(node.metrics.get('bdSeq')?.value).toBe(1);
    expect(born[0].metrics.get('Session/User')?.value).toBe('Zebulon Quixote');
  });

  it('has the NDEATH as its Will, and comes back with the next bdSeq after the network drops', async () => {
    const instance = start();
    await enable(instance);
    await births([`resource-${resourceId}`]);
    host.skip();

    proxy.cut();

    const will = await host.next('NDEATH');
    expect(will.topic).toBe(`spBv1.0/${GROUP}/NDEATH/${NODE}`);
    expect(will.seq).toBeNull();
    expect(will.retain).toBe(false);
    // The host subscribes with QoS 1, so the delivery QoS is the one the Will was set with.
    expect(will.qos).toBe(1);
    expect([...will.metrics.values()]).toEqual([{ name: 'bdSeq', type: 'Int64', value: 0 }]);
    const { node } = await births([`resource-${resourceId}`]);
    expect(node.seq).toBe(0);
    expect(node.metrics.get('bdSeq')?.value).toBe(1);
  });

  it('answers a rebirth command and the rebirth button with all births and the same bdSeq', async () => {
    const instance = start();
    await enable(instance);
    const device = `resource-${resourceId}`;
    await births([device]);

    host.skip();
    await host.client.publishAsync(`spBv1.0/${GROUP}/NCMD/${NODE}`, rebirthCommand(), { qos: 1 });
    const again = await births([device]);
    expect(again.node.seq).toBe(0);
    expect(again.born[0].seq).toBe(1);
    expect(again.node.metrics.get('bdSeq')?.value).toBe(0);

    host.skip();
    instance.manager.requestRebirth(serverId);
    expect((await births([device])).node.metrics.get('bdSeq')?.value).toBe(0);

    // The feed is read-only: a device command changes nothing.
    host.skip();
    await host.client.publishAsync(`spBv1.0/${GROUP}/DCMD/${NODE}/${device}`, rebirthCommand(), { qos: 1 });
    await sleep(500);
    expect(host.unread.filter((message) => message.type !== 'DCMD')).toEqual([]);
  });

  it('waits for its primary host, and ends the session when the host goes offline', async () => {
    const stateTopic = `spBv1.0/STATE/scada-${resourceId}-${Date.now()}`;
    const hostId = stateTopic.split('/')[2];
    const state = (online: boolean) =>
      host.client.publishAsync(stateTopic, JSON.stringify({ online, timestamp: Date.now() }), {
        qos: 1,
        retain: true,
      });
    await state(false);
    const instance = start();
    await enable(instance, { primaryHostId: hostId });
    await eventually(
      async () => (await instance.feeds.find(serverId))?.status?.state === 'waiting_for_host',
      'the waiting status',
    );
    await sleep(400);
    expect(host.messages.filter((message) => message.type === 'NBIRTH')).toEqual([]);

    await state(true);
    const first = await births([`resource-${resourceId}`]);
    host.skip();

    await state(false);
    const death = await host.next('NDEATH');
    expect(death.metrics.get('bdSeq')?.value).toBe(first.node.metrics.get('bdSeq')?.value);
    await sleep(600);
    expect(host.unread.filter((message) => message.type === 'NBIRTH')).toEqual([]);

    await state(true);
    const second = await births([`resource-${resourceId}`]);
    expect(second.node.metrics.get('bdSeq')?.value).toBeGreaterThan(first.node.metrics.get('bdSeq')?.value as number);
    await host.client.publishAsync(stateTopic, '', { retain: true });
  });

  it('births, rebirths and kills devices as resources, meters and plugin definitions come and go', async () => {
    const instance = start();
    await enable(instance);
    await births([`resource-${resourceId}`]);
    host.skip();

    const added = await source.getRepository(Resource).save({ name: 'Lathe', type: ResourceType.Machine });
    instance.manager.changed({ kind: 'resource', ids: [added.id] });
    expect((await host.next('DBIRTH', `resource-${added.id}`)).metrics.get('Info/Name')?.value).toBe('Lathe');

    const meter = await source.getRepository(ResourceMeter).save({ resourceId, name: 'Energy kWh' });
    instance.manager.changed({ kind: 'resource', ids: [resourceId] });
    await host.next('DDEATH', `resource-${resourceId}`);
    const reborn = await host.next('DBIRTH', `resource-${resourceId}`);
    expect(reborn.metrics.get(`Meter/${meter.id}/Name`)?.value).toBe('Energy kWh');
    expectTypes(reborn, RESOURCE_METRICS);

    await source.getRepository(Resource).softDelete(added.id);
    instance.manager.changed({ kind: 'resource', ids: [added.id] });
    await host.next('DDEATH', `resource-${added.id}`);
  });

  it('reports readers going online and offline on whichever instance holds them', async () => {
    const leader = start(await valkeyCluster('a'));
    await enable(leader);
    const reader = await source
      .getRepository(Attractap)
      .save({ name: 'Door reader', resources: [{ id: resourceId } as Resource] });
    await births([`resource-${resourceId}`]);
    await leader.manager.reconcile();
    const birth = await host.next('DBIRTH', `reader-${reader.id}`);
    expect(birth.metrics.get('Online')?.value).toBe(false);
    expectTypes(birth, READER_METRICS);
    const other = start(await valkeyCluster('b'));
    await other.manager.refresh();
    host.skip();

    other.cluster.presence.socketConnected(reader.id, 'socket-1');
    expect((await host.next('DDATA', `reader-${reader.id}`)).metrics.get('Online')?.value).toBe(true);
    await eventually(
      () => host.messages.some((m) => m.metrics.get('Readers/Online')?.value === 1),
      'the resource reader count',
    );

    host.skip();
    other.cluster.presence.socketDisconnected(reader.id, 'socket-1');
    expect((await host.next('DDATA', `reader-${reader.id}`)).metrics.get('Online')?.value).toBe(false);
  });

  it('is published by one instance, which learns of changes made on another, and is taken over', async () => {
    const first = start(await valkeyCluster('a'));
    await enable(first);
    await births([`resource-${resourceId}`]);
    const second = start(await valkeyCluster('b'));
    await second.manager.refresh();
    await sleep(500);
    expect(host.messages.filter((message) => message.type === 'NBIRTH')).toHaveLength(1);
    host.skip();

    // A change made on the instance that does not publish.
    await startSession();
    second.manager.changed({ kind: 'resource', ids: [resourceId] });
    expect((await host.next('DDATA', `resource-${resourceId}`)).metrics.get('State/InUse')?.value).toBe(true);

    // A change whose message was lost is repaired by the reconcile.
    await source.getRepository(Resource).update(resourceId, { name: 'Laser 2' });
    await sleep(400);
    expect(host.unread.some((message) => message.metrics.has('Info/Name'))).toBe(false);
    await first.manager.reconcile();
    expect((await host.next('DDATA', `resource-${resourceId}`)).metrics.get('Info/Name')?.value).toBe('Laser 2');

    // The leader's database connection dies: it stops publishing, and one instance takes over with a new bdSeq.
    host.skip();
    await source.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
       WHERE application_name = 'attraccess-leader-lock' AND datname = current_database()`,
    );
    expect((await host.next('NDEATH')).metrics.get('bdSeq')?.value).toBe(0);
    const takeover = await births([`resource-${resourceId}`]);
    expect(takeover.node.metrics.get('bdSeq')?.value).toBe(1);
    await sleep(500);
    expect(host.unread.filter((message) => message.type === 'NBIRTH')).toEqual([]);

    // The leader shuts down: the survivor publishes a full birth with the next bdSeq.
    host.skip();
    const status = (await first.feeds.find(serverId))?.status;
    const leader = status?.instanceId === first.cluster.instanceId ? first : second;
    await leader.manager.beforeApplicationShutdown();
    expect((await host.next('NDEATH')).metrics.get('bdSeq')?.value).toBe(1);
    expect((await births([`resource-${resourceId}`])).node.metrics.get('bdSeq')?.value).toBe(2);
  });

  it('sends an NDEATH when the feed is disabled or the license is lost', async () => {
    const instance = start();
    await enable(instance);
    await births([`resource-${resourceId}`]);
    host.skip();

    await enable(instance, { enabled: false });
    expect((await host.next('NDEATH')).metrics.get('bdSeq')?.value).toBe(0);

    await enable(instance);
    await births([`resource-${resourceId}`]);
    host.skip();
    world.license.valid = false;
    await instance.manager.reconcile();
    expect((await host.next('NDEATH')).metrics.get('bdSeq')?.value).toBe(1);
    await sleep(500);
    expect(host.unread).toEqual([]);
  });

  it('keeps its session when the server is saved again with the same connection settings', async () => {
    const instance = start();
    await source.getRepository(MqttServer).update(serverId, { username: 'attraccess', password: 'enc-1:secret' });
    await enable(instance);
    await births([`resource-${resourceId}`]);
    host.skip();

    // The server store encrypts the unchanged password anew on every save.
    await source.getRepository(MqttServer).update(serverId, { password: 'enc-2:secret', name: 'Renamed' });
    await instance.manager.reconcile();
    await sleep(600);
    expect(host.unread).toEqual([]);

    await source.getRepository(MqttServer).update(serverId, { password: 'enc-3:another' });
    await instance.manager.reconcile();
    await host.next('NDEATH');
    await births([`resource-${resourceId}`]);
  });

  it('publishes only the switched on categories', async () => {
    const instance = start();
    await enable(instance, { categories: { ...allCategories(), usageSessions: false, releaseDecisions: false } });
    const { node, born } = await births([`resource-${resourceId}`]);
    expect([...node.metrics.keys()].filter((name) => name.startsWith('Release/'))).toEqual([]);
    expect([...born[0].metrics.keys()].filter((name) => /^(Session|LastSession|Release)\//.test(name))).toEqual([]);
  });
});
