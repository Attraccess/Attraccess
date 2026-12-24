// A broker keeps one connection per client ID: whether several API instances, or two installations, stay connected to a
// real one at the same time.
import { Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { NewMqttServer } from '@attraccess/application-models';
import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';
import { ClusterService } from '../cluster/cluster.service';
import { FakeMqttServerStore } from './fake-mqtt-server.store';
import { MqttClientIds } from './mqtt-client-ids';
import { MqttClientService } from './mqtt-client.service';
import { MqttConnectionEvent } from './mqtt-connection.event';

/** Longer than the 5 s a client waits before it reconnects, which is when two clients throw each other off. */
const WATCHED_MS = 7_000;

describe('MQTT client IDs of several API instances on Mosquitto (e2e)', () => {
  let broker: StartedTestContainer;
  let services: MqttClientService[] = [];

  const connect = async (instanceName: string, clientId: Partial<NewMqttServer>) => {
    const store = new FakeMqttServerStore();
    const address = { host: broker.getHost(), port: broker.getMappedPort(1883) };
    const { id } = await store.createServer({ name: 'Broker', ...address, ...clientId });
    const events = new EventEmitter2();
    const drops: number[] = [];
    events.on(MqttConnectionEvent.EVENT_NAME, ({ connected }: MqttConnectionEvent) => {
      if (!connected) drops.push(Date.now());
    });
    const service = new MqttClientService(
      store,
      events,
      { isEncrypted: () => true, decrypt: (value: string) => value } as never,
      { mqttServersHealthy: { set: () => undefined } } as never,
      { time: (_target: string, _operation: string, run: () => Promise<unknown>) => run() } as never,
      new MqttClientIds(new ClusterService(null, { instanceName })),
    );
    services.push(service);
    await service.connect(id);
    return { drops, isConnected: () => service.isConnected(id) };
  };
  const watch = () => new Promise((resolve) => setTimeout(resolve, WATCHED_MS));

  beforeAll(async () => {
    for (const level of ['log', 'debug', 'warn', 'error'] as const) {
      jest.spyOn(Logger.prototype, level).mockImplementation();
    }
    broker = await new GenericContainer('eclipse-mosquitto:2')
      .withCopyContentToContainer([
        { content: 'listener 1883\nallow_anonymous true\n', target: '/mosquitto/config/mosquitto.conf' },
      ])
      .withWaitStrategy(Wait.forLogMessage(/mosquitto version .* running/))
      .withExposedPorts(1883)
      .start();
  }, 120_000);

  afterEach(async () => {
    await Promise.all(services.map((service) => service.onModuleDestroy()));
    services = [];
  });
  afterAll(() => broker?.stop());

  it.each<[string, Partial<NewMqttServer>, [string, string]]>([
    ['two servers without a configured ID', {}, ['api-1', 'api-2']],
    ['two installations with the same server name', {}, ['attraccess:3000', 'attraccess:3000']],
    ['an ID plus server name', { clientIdMode: 'with_server_name', clientId: 'workshop' }, ['api-1', 'api-2']],
    [
      'a list with an entry for one of them',
      { clientIdMode: 'per_server', clientIdsByServer: [{ serverName: 'api-1', clientId: 'one' }] },
      ['api-1', 'api-2'],
    ],
  ])(
    'keeps both connected: %s',
    async (_case, clientId, names) => {
      const both = [await connect(names[0], clientId), await connect(names[1], clientId)];
      await watch();
      expect(both.map(({ drops }) => drops)).toEqual([[], []]);
      expect(both.every(({ isConnected }) => isConnected())).toBe(true);
    },
    30_000,
  );

  it('lets only one be connected with the same ID for all servers', async () => {
    const first = await connect('api-1', { clientIdMode: 'shared', clientId: 'workshop' });
    await connect('api-2', { clientIdMode: 'shared', clientId: 'workshop' });
    await watch();
    expect(first.drops.length).toBeGreaterThan(0);
  }, 30_000);
});
