import { MqttServer, Resource } from '@attraccess/database-entities';
import { ScadaPersonalData } from '@attraccess/application-models';
import { LicenseError } from '../license/license.service';
import { NODE_METRICS, RESOURCE_METRICS } from './catalogue/scada-catalogue';
import { allCategories } from './config/scada-feed-defaults';
import { eventually, rebirthCommand, sleep } from './testing/scada-host.test-fixture';
import { expectTypes, GROUP, NODE, useScadaBroker } from '../database/adapters/scada/scada-broker.test-fixture';

jest.setTimeout(120_000);

/** Long enough that a read made without waiting would finish well inside it. */
const COALESCE_MS = 400;

/**
 * Sparkplug B compliance against a real broker (mosquitto) and database: topics, types, sequence numbers, timestamps,
 * birth completeness, the Will, rebirth, the primary host and the single publisher among instances. Device lifecycle
 * is in `scada-feed-devices.integration.spec.ts`. After every test, the fixture checks the sequence numbers,
 * timestamps and QoS of everything the host received.
 */
describe('SCADA feed on a real broker', () => {
  const t = useScadaBroker();

  it('births the node and every device with all metrics, sends their values, then only changes in sequence', async () => {
    const instance = t.start(undefined, { coalesceMs: COALESCE_MS });
    await t.enable(instance);
    const device = `resource-${t.resourceId}`;
    const { node, born, values } = await t.births([device]);

    expect(node.topic).toBe(`spBv1.0/${GROUP}/NBIRTH/${NODE}`);
    expect(node.seq).toBe(0);
    expect(node.retain).toBe(false);
    expect(node.metrics.get('bdSeq')).toEqual({
      name: 'bdSeq',
      type: 'Int64',
      value: 0,
      timestamp: expect.any(Number),
    });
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
    expect(birth.metrics.get('Info/Id')?.value).toBe(t.resourceId);
    expect(birth.metrics.get('State/Status')?.value).toBe('free');
    expect(birth.metrics.get('Session/StartedAt')?.value).toBeNull();

    // The values follow as data, for hosts that take none from births: static ones and nulls included.
    expect(values?.node.seq).toBe(2);
    expect(values?.node.metrics.get('Info/Version')?.value).toBe('9.9.9');
    expect(values?.node.metrics.get('Stats/Resources')?.value).toBe(1);
    expect(values?.devices.map((message) => [message.device, message.seq])).toEqual([[device, 3]]);
    expect(values?.devices[0].metrics.get('Info/Name')?.value).toBe('Laser');
    expect(values?.devices[0].metrics.get('Session/StartedAt')?.value).toBeNull();

    t.host.skip();
    const session = await t.startSession();
    const changedAt = Date.now();
    // Two changes signalled within the coalescing window are one message that carries both. The second is made once
    // a read for the first alone would long be done.
    instance.manager.changed({ kind: 'resource', ids: [t.resourceId] });
    await sleep(COALESCE_MS / 4);
    await t.source.getRepository(Resource).update(t.resourceId, { name: 'Laser 2' });
    instance.manager.changed({ kind: 'resource', ids: [t.resourceId] });
    const nodeData = await t.host.next('NDATA');
    const data = await t.host.next('DDATA', device);
    expect(Date.now() - changedAt).toBeLessThan(3_000);
    expect(nodeData.seq).toBe(4);
    expect(data.seq).toBe(5);
    expect(nodeData.metrics.get('Stats/ActiveSessions')?.value).toBe(1);
    expect(data.metrics.get('State/Status')?.value).toBe('in_use');
    expect(data.metrics.get('Session/Id')?.value).toBe(session.id);
    expect(data.metrics.get('Info/Name')?.value).toBe('Laser 2');
    expect(data.metrics.has('Info/Id')).toBe(false);
    for (const name of data.metrics.keys()) expect(birth.metrics.has(name)).toBe(true);
    await sleep(500);
    expect(t.host.unread).toEqual([]);

    // Nothing of the user is on the wire while personal data is off.
    for (const message of t.host.messages) {
      for (const secret of ['zed.secretuser', 'zed@secret.example', 'Zebulon', 'Quixote']) {
        expect(message.raw.includes(secret)).toBe(false);
      }
      expect([...message.metrics.keys()].filter((name) => name.endsWith('User'))).toEqual([]);
    }
  });

  it('sends only births and changes while values after births are switched off', async () => {
    const instance = t.start(undefined, { coalesceMs: COALESCE_MS });
    await t.enable(instance, { publishValuesAfterBirth: false });
    const device = `resource-${t.resourceId}`;
    const { values } = await t.births([device]);
    expect(values).toBeNull();
    await sleep(500);
    expect(t.host.unread).toEqual([]);

    await t.startSession();
    instance.manager.changed({ kind: 'resource', ids: [t.resourceId] });
    expect((await t.host.next('NDATA')).seq).toBe(2);
    const data = await t.host.next('DDATA', device);
    expect(data.seq).toBe(3);
    expect(data.metrics.has('Info/Name')).toBe(false);

    // Switching them on restarts the session, which now sends them.
    t.host.skip();
    await t.enable(instance);
    expect((await t.host.next('NDEATH')).metrics.get('bdSeq')?.value).toBe(0);
    const again = await t.births([device]);
    expect(again.node.metrics.get('bdSeq')?.value).toBe(1);
    expect(again.values?.devices[0].metrics.get('Info/Name')?.value).toBe('Laser');
  });

  it('publishes the name once personal data is switched on, after an NDEATH and a new session', async () => {
    const instance = t.start();
    await t.enable(instance);
    await t.births([`resource-${t.resourceId}`]);
    await t.startSession();
    t.host.skip();

    await t.enable(instance, { personalData: ScadaPersonalData.NAME });

    const death = await t.host.next('NDEATH');
    expect(death.metrics.get('bdSeq')?.value).toBe(0);
    const { node, born } = await t.births([`resource-${t.resourceId}`]);
    expect(node.metrics.get('bdSeq')?.value).toBe(1);
    expect(born[0].metrics.get('Session/User')?.value).toBe('Zebulon Quixote');
  });

  it('has the NDEATH as its Will, and comes back with the next bdSeq after the network drops', async () => {
    const instance = t.start();
    await t.enable(instance);
    await t.births([`resource-${t.resourceId}`]);
    t.host.skip();

    t.proxy.cut();

    const will = await t.host.next('NDEATH');
    expect(will.topic).toBe(`spBv1.0/${GROUP}/NDEATH/${NODE}`);
    expect(will.seq).toBeNull();
    expect(will.retain).toBe(false);
    // The host subscribes with QoS 1, so the delivery QoS is the one the Will was set with.
    expect(will.qos).toBe(1);
    expect([...will.metrics.values()]).toEqual([
      { name: 'bdSeq', type: 'Int64', value: 0, timestamp: expect.any(Number) },
    ]);
    const { node } = await t.births([`resource-${t.resourceId}`]);
    expect(node.seq).toBe(0);
    expect(node.metrics.get('bdSeq')?.value).toBe(1);
  });

  it('answers a rebirth command and the rebirth button with all births and the same bdSeq', async () => {
    const instance = t.start();
    await t.enable(instance);
    const device = `resource-${t.resourceId}`;
    await t.births([device]);

    t.host.skip();
    await t.host.client.publishAsync(`spBv1.0/${GROUP}/NCMD/${NODE}`, rebirthCommand(), { qos: 1 });
    const again = await t.births([device]);
    expect(again.node.seq).toBe(0);
    expect(again.born[0].seq).toBe(1);
    expect(again.node.metrics.get('bdSeq')?.value).toBe(0);
    expect([again.values?.node.seq, again.values?.devices[0].seq]).toEqual([2, 3]);

    t.host.skip();
    instance.manager.requestRebirth(t.serverId);
    const button = await t.births([device]);
    expect(button.node.metrics.get('bdSeq')?.value).toBe(0);
    expect(button.values?.devices[0].metrics.get('Info/Name')?.value).toBe('Laser');

    // The feed is read-only: a device command changes nothing.
    t.host.skip();
    await t.host.client.publishAsync(`spBv1.0/${GROUP}/DCMD/${NODE}/${device}`, rebirthCommand(), { qos: 1 });
    await sleep(500);
    expect(t.host.unread.filter((message) => message.type !== 'DCMD')).toEqual([]);
  });

  it('waits for its primary host, and ends the session when the host goes offline', async () => {
    const stateTopic = `spBv1.0/STATE/scada-${t.resourceId}-${Date.now()}`;
    const hostId = stateTopic.split('/')[2];
    const state = (online: boolean) =>
      t.host.client.publishAsync(stateTopic, JSON.stringify({ online, timestamp: Date.now() }), {
        qos: 1,
        retain: true,
      });
    await state(false);
    const instance = t.start();
    await t.enable(instance, { primaryHostId: hostId });
    await eventually(
      async () => (await instance.feeds.find(t.serverId))?.status?.state === 'waiting_for_host',
      'the waiting status',
    );
    await sleep(400);
    expect(t.host.messages.filter((message) => message.type === 'NBIRTH')).toEqual([]);

    await state(true);
    const first = await t.births([`resource-${t.resourceId}`]);
    t.host.skip();

    await state(false);
    const death = await t.host.next('NDEATH');
    expect(death.metrics.get('bdSeq')?.value).toBe(first.node.metrics.get('bdSeq')?.value);
    await sleep(600);
    expect(t.host.unread.filter((message) => message.type === 'NBIRTH')).toEqual([]);

    await state(true);
    const second = await t.births([`resource-${t.resourceId}`]);
    expect(second.node.metrics.get('bdSeq')?.value).toBeGreaterThan(first.node.metrics.get('bdSeq')?.value as number);
    await t.host.client.publishAsync(stateTopic, '', { retain: true });
  });

  it('is published by one instance, which learns of changes made on another, and is taken over', async () => {
    const first = t.start(await t.valkeyCluster('a'));
    await t.enable(first);
    await t.births([`resource-${t.resourceId}`]);
    const second = t.start(await t.valkeyCluster('b'));
    await second.manager.refresh();
    await sleep(500);
    expect(t.host.messages.filter((message) => message.type === 'NBIRTH')).toHaveLength(1);
    t.host.skip();

    // A change made on the instance that does not publish.
    await t.startSession();
    second.manager.changed({ kind: 'resource', ids: [t.resourceId] });
    expect((await t.host.next('DDATA', `resource-${t.resourceId}`)).metrics.get('State/InUse')?.value).toBe(true);

    // A change whose message was lost is repaired by the reconcile.
    await t.source.getRepository(Resource).update(t.resourceId, { name: 'Laser 2' });
    await sleep(400);
    expect(t.host.unread.some((message) => message.metrics.has('Info/Name'))).toBe(false);
    await first.manager.reconcile();
    expect((await t.host.next('DDATA', `resource-${t.resourceId}`)).metrics.get('Info/Name')?.value).toBe('Laser 2');

    // The leader's database connection dies: it stops publishing, and one instance takes over with a new bdSeq.
    t.host.skip();
    await t.source.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
       WHERE application_name = 'attraccess-leader-lock' AND datname = current_database()`,
    );
    expect((await t.host.next('NDEATH')).metrics.get('bdSeq')?.value).toBe(0);
    const takeover = await t.births([`resource-${t.resourceId}`]);
    expect(takeover.node.metrics.get('bdSeq')?.value).toBe(1);
    await sleep(500);
    expect(t.host.unread.filter((message) => message.type === 'NBIRTH')).toEqual([]);

    // The leader shuts down: the survivor publishes a full birth with the next bdSeq.
    t.host.skip();
    const status = (await first.feeds.find(t.serverId))?.status;
    const leader = status?.instanceId === first.cluster.instanceId ? first : second;
    await leader.manager.beforeApplicationShutdown();
    expect((await t.host.next('NDEATH')).metrics.get('bdSeq')?.value).toBe(1);
    expect((await t.births([`resource-${t.resourceId}`])).node.metrics.get('bdSeq')?.value).toBe(2);
  });

  it('sends an NDEATH when the feed is disabled or the license is lost', async () => {
    const instance = t.start();
    await t.enable(instance);
    await t.births([`resource-${t.resourceId}`]);
    t.host.skip();

    await t.enable(instance, { enabled: false });
    expect((await t.host.next('NDEATH')).metrics.get('bdSeq')?.value).toBe(0);

    await t.enable(instance);
    await t.births([`resource-${t.resourceId}`]);
    t.host.skip();
    t.world.license.valid = false;
    await instance.manager.reconcile();
    expect((await t.host.next('NDEATH')).metrics.get('bdSeq')?.value).toBe(1);
    await sleep(500);
    expect(t.host.unread).toEqual([]);
  });

  it('keeps publishing when the license cannot be checked, and stops when it is lost', async () => {
    const instance = t.start();
    await t.enable(instance);
    const device = `resource-${t.resourceId}`;
    await t.births([device]);
    t.host.skip();

    // The database is away for the license check: that is no reason to end the session.
    t.world.license.failure = new Error('connection terminated');
    await instance.manager.reconcile();
    await sleep(500);
    expect(t.host.unread).toEqual([]);
    await t.source.getRepository(Resource).update(t.resourceId, { name: 'Laser 2' });
    instance.manager.changed({ kind: 'resource', ids: [t.resourceId] });
    expect((await t.host.next('DDATA', device)).metrics.get('Info/Name')?.value).toBe('Laser 2');

    t.world.license.failure = new LicenseError('no scada module');
    await instance.manager.reconcile();
    expect((await t.host.next('NDEATH')).metrics.get('bdSeq')?.value).toBe(0);
    await sleep(500);
    expect(t.host.unread).toEqual([]);
  });
  it('keeps its session when the server is saved again with the same connection settings', async () => {
    const instance = t.start();
    await t.source.getRepository(MqttServer).update(t.serverId, { username: 'attraccess', password: 'enc-1:secret' });
    await t.enable(instance);
    await t.births([`resource-${t.resourceId}`]);
    t.host.skip();

    // The server store encrypts the unchanged password anew on every save.
    await t.source.getRepository(MqttServer).update(t.serverId, { password: 'enc-2:secret', name: 'Renamed' });
    await instance.manager.reconcile();
    await sleep(600);
    expect(t.host.unread).toEqual([]);

    await t.source.getRepository(MqttServer).update(t.serverId, { password: 'enc-3:another' });
    await instance.manager.reconcile();
    await t.host.next('NDEATH');
    await t.births([`resource-${t.resourceId}`]);
  });

  it('publishes only the switched on categories', async () => {
    const instance = t.start();
    await t.enable(instance, { categories: { ...allCategories(), usageSessions: false, releaseDecisions: false } });
    const { node, born } = await t.births([`resource-${t.resourceId}`]);
    expect([...node.metrics.keys()].filter((name) => name.startsWith('Release/'))).toEqual([]);
    expect([...born[0].metrics.keys()].filter((name) => /^(Session|LastSession|Release)\//.test(name))).toEqual([]);
  });
});
