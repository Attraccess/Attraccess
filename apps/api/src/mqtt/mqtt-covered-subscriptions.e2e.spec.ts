// Brokers differ in what overlapping subscriptions of one client bring: Mosquitto sends a message once for each of them,
// RabbitMQ sends what it keeps only for a filter without wildcards.
import { Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { connect, type MqttClient } from 'mqtt';
import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';
import { FakeMqttServerStore } from './fake-mqtt-server.store';
import { MqttClientService } from './mqtt-client.service';
import { MqttMessageEvent } from './mqtt-message.event';

const LOGIN = { username: 'tester', password: 'a password of this test' };

const BROKERS = [
  {
    name: 'Mosquitto',
    container: () =>
      new GenericContainer('eclipse-mosquitto:2')
        .withCopyContentToContainer([
          { content: 'listener 1883\nallow_anonymous true\n', target: '/mosquitto/config/mosquitto.conf' },
        ])
        .withWaitStrategy(Wait.forLogMessage(/mosquitto version .* running/)),
  },
  {
    name: 'RabbitMQ',
    container: () =>
      new GenericContainer('rabbitmq:4.3.4-management')
        .withEnvironment({ RABBITMQ_DEFAULT_USER: LOGIN.username, RABBITMQ_DEFAULT_PASS: LOGIN.password })
        .withCommand(['bash', '-c', 'rabbitmq-plugins enable --offline rabbitmq_mqtt; rabbitmq-server'])
        .withWaitStrategy(Wait.forLogMessage('Server startup complete')),
  },
];

const settled = () => new Promise((resolve) => setTimeout(resolve, 500));

describe.each(BROKERS)('overlapping topic filters on $name (e2e)', ({ name, container }) => {
  let broker: StartedTestContainer;
  let service: MqttClientService;
  let device: MqttClient;
  let heard: string[] = [];

  const hears = async (act: () => Promise<unknown>) => {
    heard = [];
    await act();
    await settled();
    return heard;
  };

  beforeAll(async () => {
    for (const level of ['log', 'debug', 'warn', 'error'] as const) {
      jest.spyOn(Logger.prototype, level).mockImplementation();
    }
    broker = await container().withExposedPorts(1883).start();
    const address = { host: broker.getHost(), port: broker.getMappedPort(1883) };
    const store = new FakeMqttServerStore();
    await store.createServer({ name, ...address, ...LOGIN });
    const events = new EventEmitter2();
    events.on(MqttMessageEvent.EVENT_NAME, ({ topic, payload, retained }: MqttMessageEvent) =>
      heard.push(`${topic}=${payload}${retained ? ' (kept)' : ''}`),
    );
    service = new MqttClientService(
      store,
      events,
      { isEncrypted: () => true, decrypt: (value: string) => value } as never,
      { mqttServersHealthy: { set: jest.fn() } } as never,
      { time: (_kind: string, _what: string, work: () => unknown) => work() } as never,
    );
    device = connect(`mqtt://${address.host}:${address.port}`, LOGIN);
    await new Promise<void>((resolve) => device.once('connect', () => resolve()));
  }, 180_000);

  afterAll(async () => {
    await service?.onModuleDestroy();
    device?.end(true);
    await broker?.stop();
    jest.restoreAllMocks();
  }, 60_000);

  it('brings every message once and what the broker keeps to whoever subscribes', async () => {
    const press = () => device.publishAsync('plug/button', 'press', { qos: 1 });
    await device.publishAsync('plug/state', 'ON', { qos: 1, retain: true });

    await service.subscribe(1, 'plug/button', undefined, true);
    await service.subscribe(1, 'plug/#', 1, true);
    expect(await hears(press)).toEqual(['plug/button=press']);

    // Covered already, and still told what the broker keeps.
    expect(await hears(() => service.subscribe(1, 'plug/state', undefined, true))).toEqual(['plug/state=ON (kept)']);
    expect(await hears(() => device.publishAsync('plug/state', 'OFF', { qos: 1, retain: true }))).toEqual([
      'plug/state=OFF',
    ]);
    expect(await hears(() => service.requestRetained(1, 'plug/state'))).toEqual(['plug/state=OFF (kept)']);

    await service.unsubscribe(1, 'plug/#', 1);
    expect(await hears(press)).toEqual(['plug/button=press']);
    expect(await hears(() => device.publishAsync('plug/other', 'x', { qos: 1 }))).toEqual([]);
  }, 60_000);
});
