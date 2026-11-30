import type { MqttServerRecord, ScadaFeedRecord } from '@attraccess/application-models';
import { FakeMqttServerStore } from '../../mqtt/fake-mqtt-server.store';
import { MqttServerUpdateChecks } from '../../mqtt/mqtt-server-update-checks';
import type { ScadaFeedStore } from '../feed/scada-feed-store.port';
import { SERVER_EDIT_CONFLICT_HINT, ScadaServerEditGuard } from './scada-server-edit-guard';

const feed = (mqttServerId: number, edgeNodeId: string, groupId = 'Attraccess', enabled = true) =>
  ({ mqttServerId, enabled, groupId, edgeNodeId }) as ScadaFeedRecord;

describe('ScadaServerEditGuard', () => {
  let servers: FakeMqttServerStore;
  let feeds: Map<number, ScadaFeedRecord>;
  let listEnabled: jest.Mock;
  let store: ScadaFeedStore;
  let guard: ScadaServerEditGuard;
  /** Server 2 as it is stored, with `changes` applied: what the service checks before saving. */
  const edited = async (changes: Partial<MqttServerRecord>) =>
    ({ ...(await servers.findServer(2)), ...changes }) as MqttServerRecord;

  beforeEach(async () => {
    servers = new FakeMqttServerStore();
    await servers.createServer({ name: 'Hall', host: 'broker.local', port: 1883 });
    await servers.createServer({ name: 'Workshop', host: 'broker.local', port: 1883, clientId: 'workshop' });
    feeds = new Map([
      [1, feed(1, 'hall')],
      [2, feed(2, 'hall', 'Second')],
    ]);
    listEnabled = jest.fn(async () => [...feeds.values()].filter((entry) => entry.enabled));
    store = { find: async (id: number) => feeds.get(id) ?? null, listEnabled } as unknown as ScadaFeedStore;
    guard = new ScadaServerEditGuard(store, servers, new MqttServerUpdateChecks());
  });

  it('allows a new identity that collides with no feed', async () => {
    await expect(guard.assertAllowed(await edited({ host: 'elsewhere.local' }))).resolves.toBeUndefined();
    await expect(guard.assertAllowed(await edited({ clientId: 'second' }))).resolves.toBeUndefined();
    expect(listEnabled).toHaveBeenCalled();
  });

  it('refuses a client ID change that gives the feed the client ID of another one, saying what to do here', async () => {
    const refusal = guard.assertAllowed(await edited({ clientId: null }));

    await expect(refusal).rejects.toMatchObject({ status: 409 });
    await expect(refusal).rejects.toThrow(
      'The SCADA feed of MQTT server "Hall" already connects to the same broker with the MQTT client ID ' +
        `"attraccess-spb-hall". ${SERVER_EDIT_CONFLICT_HINT}`,
    );
    expect(SERVER_EDIT_CONFLICT_HINT).toBe(
      "Change the edge node ID in this server's SCADA feed section first, or keep the old host, port and client ID.",
    );
  });

  it('treats a host that differs only in case and spaces as the same broker and checks nothing', async () => {
    // Stored like this, the feeds would already collide if the edit were checked.
    feeds.set(2, feed(2, 'hall'));

    await expect(guard.assertAllowed(await edited({ host: '  Broker.LOCAL ', name: 'Renamed' }))).resolves.toBe(
      undefined,
    );
    expect(listEnabled).not.toHaveBeenCalled();
  });

  it('checks nothing for a server whose feed is off', async () => {
    feeds.set(2, feed(2, 'hall', 'Second', false));

    await expect(guard.assertAllowed(await edited({ clientId: null }))).resolves.toBeUndefined();
    expect(listEnabled).not.toHaveBeenCalled();
  });

  it('runs as one of the checks of an MQTT server edit', async () => {
    const checks = new MqttServerUpdateChecks();
    new ScadaServerEditGuard(store, servers, checks).onModuleInit();

    await expect(checks.assertAllowed(await edited({ clientId: null }))).rejects.toMatchObject({ status: 409 });
  });
});
