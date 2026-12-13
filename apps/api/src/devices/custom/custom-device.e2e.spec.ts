// The parts of self-defined devices that depend on how a real broker behaves: kept messages, an edit of the server and
// a broker that goes away.
import { ResourceFlowNodeType } from '@attraccess/application-models';
import { MAIN_DEVICE_PART } from '@attraccess/plugins-backend-sdk';
import { Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { connect, type MqttClient } from 'mqtt';
import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';
import { FakeMqttServerStore } from '../../mqtt/fake-mqtt-server.store';
import { MqttClientService } from '../../mqtt/mqtt-client.service';
import { MqttConnectionEvent } from '../../mqtt/mqtt-connection.event';
import { MqttMessageEvent } from '../../mqtt/mqtt-message.event';
import { MqttServerChangedEvent } from '../../mqtt/mqtt-server-changed.event';
import { DeviceWatchService } from '../device-watch.service';
import { DeviceFlowRig, eventually, quiet } from '../testing/device-flow-rig.test-fixture';
import { MqttTopicsService } from './mqtt/mqtt-topics.service';
import { BROKER, CustomDeviceRig } from './testing/custom-device-rig.test-fixture';
import type { FakeMqttBroker } from './testing/fake-mqtt-broker.test-fixture';

const startBroker = () =>
  new GenericContainer('eclipse-mosquitto:2')
    .withCopyContentToContainer([
      { content: 'listener 1883\nallow_anonymous true\n', target: '/mosquitto/config/mosquitto.conf' },
    ])
    .withExposedPorts(1883)
    .withWaitStrategy(Wait.forLogMessage(/mosquitto version .* running/))
    .start();

/** The device's own connection. */
async function deviceAt(container: StartedTestContainer): Promise<MqttClient> {
  const client = connect(`mqtt://${container.getHost()}:${container.getMappedPort(1883)}`);
  await new Promise<void>((resolve) => client.once('connect', () => resolve()));
  return client;
}

describe('a self-defined device on a real broker (e2e)', () => {
  let [first, second]: StartedTestContainer[] = [];
  let store: FakeMqttServerStore;
  let client: MqttClientService;
  let rig: CustomDeviceRig;
  let watch: DeviceWatchService;
  const devices: MqttClient[] = [];

  beforeAll(async () => {
    for (const level of ['log', 'debug', 'warn', 'error'] as const) {
      jest.spyOn(Logger.prototype, level).mockImplementation();
    }
    [first, second] = await Promise.all([startBroker(), startBroker()]);
    store = new FakeMqttServerStore();
    await store.createServer({ name: 'Broker', host: first.getHost(), port: first.getMappedPort(1883) });
    const events = new EventEmitter2();
    client = new MqttClientService(
      store,
      events,
      { isEncrypted: () => true, decrypt: (value: string) => value } as never,
      { mqttServersHealthy: { set: jest.fn() } } as never,
      { time: (_kind: string, _what: string, work: () => unknown) => work() } as never,
    );
    const topics = new MqttTopicsService(client);
    events.on(MqttServerChangedEvent.EVENT_NAME, (event: MqttServerChangedEvent) => client.onServerChanged(event));
    events.on(MqttConnectionEvent.EVENT_NAME, (event: MqttConnectionEvent) => topics.connectionChanged(event));
    events.on(MqttMessageEvent.EVENT_NAME, (event: MqttMessageEvent) => topics.messageReceived(event));
    rig = new CustomDeviceRig({ service: client, events, topics: () => topics } as unknown as FakeMqttBroker);
    rig.discovery.listenMs = 1_000;
    watch = new DeviceWatchService(rig.registry);
  }, 120_000);

  afterAll(async () => {
    watch?.onModuleDestroy();
    rig?.stop();
    await client?.onModuleDestroy();
    for (const device of devices) device.end(true);
    await Promise.all([first?.stop(), second?.stop()]);
    jest.restoreAllMocks();
  }, 60_000);

  it('starts a flow once per message although other topics of devices match it too', async () => {
    const device = await deviceAt(first);
    devices.push(device);
    const connections = [{ id: 'broker', kind: 'mqtt' as const, serverId: BROKER }];
    const source = { kind: 'mqtt' as const, connectionId: 'broker' };
    const states = ['button', 'battery'].map((name) => ({
      key: name,
      name,
      type: 'text' as const,
      source: { ...source, topic: `remote/${name}` },
    }));
    const event = { key: 'press', name: 'Press', connectionId: 'broker', topic: 'remote/#' };
    await device.publishAsync('remote/battery', '80', { retain: true, qos: 1 });
    const ids = [
      await rig.add({ connections, states, events: [event] }, 'Remote'),
      await rig.add({ connections, states }, 'The same remote'),
    ];
    const flows = new DeviceFlowRig();
    flows.offer('tested', rig.provider);
    const trigger = flows.addNode(ResourceFlowNodeType.INPUT_DEVICE_EVENT, {
      provider: 'tested',
      deviceId: ids[0],
      part: MAIN_DEVICE_PART,
      event: 'press',
    });
    const release = watch.watch('custom', ids[1]);
    const battery = (from: DeviceWatchService, provider: string, id: string) =>
      eventually(
        () => expect(from.model(provider, id)?.reading(MAIN_DEVICE_PART, 'battery')).toMatchObject({ value: '80' }),
        20_000,
      );
    try {
      // What the broker keeps reaches both, although only the wider topic is subscribed.
      await battery(watch, 'custom', ids[1]);
      await flows.start();
      await battery(flows.watch, 'tested', ids[0]);
      await quiet(500);
      for (const presses of [1, 2]) {
        await device.publishAsync('remote/button', 'press', { qos: 1 });
        await eventually(() => expect(flows.startsOf(trigger)).toHaveLength(presses));
        await quiet(300);
        expect(flows.startsOf(trigger)).toHaveLength(presses);
      }
    } finally {
      release();
      await flows.stop();
    }
  }, 60_000);

  it('follows a found device through an outage and an edit of its server', async () => {
    const device = await deviceAt(first);
    devices.push(device);
    const availability = { availability_topic: 'plug/online', device: { identifiers: ['plug'], name: 'Plug' } };
    const announce = (component: string, config: object) =>
      device.publishAsync(`homeassistant/${component}/plug/config`, JSON.stringify({ ...config, ...availability }), {
        retain: true,
        qos: 1,
      });
    await announce('switch', { name: 'Relay', command_topic: 'plug/set', state_topic: 'plug/state' });
    await announce('sensor', { name: 'Power', state_topic: 'plug/power', unit_of_measurement: 'W' });
    await device.publishAsync('plug/online', 'online', { retain: true, qos: 1 });
    await device.publishAsync('plug/power', '10', { retain: true, qos: 1 });

    const { devices: found } = await rig.discovery.discover({ serverId: BROKER });
    expect(found).toHaveLength(1);
    const id = await rig.add(found[0].definition as never, found[0].name);

    watch.watch('custom', id);
    const model = () => watch.model('custom', id);
    const state = found[0].definition?.states.find(({ name }) => name === 'Power')?.key as string;
    const power = (value: number) =>
      eventually(() => expect(model()?.reading(MAIN_DEVICE_PART, state)).toMatchObject({ value }), 20_000);
    await power(10);
    expect(model()?.health.state).toBe('reachable');

    // Offline and online again: the broker keeps the value, and only a new subscription brings it.
    await device.publishAsync('plug/online', 'offline', { retain: true, qos: 1 });
    await eventually(() => expect(model()?.interruption).toBe('device_offline'));
    await device.publishAsync('plug/online', 'online', { retain: true, qos: 1 });
    await power(10);

    // The message of an action arrives.
    const received = new Promise<string>((resolve) =>
      device.once('message', (_topic, payload) => resolve(payload.toString())),
    );
    await device.subscribeAsync('plug/set', { qos: 1 });
    const key = found[0].definition?.actions[0].key as string;
    await expect(
      rig.provider.execute({ deviceId: id, part: 'main', action: key, arguments: {}, origin: 'flow' } as never),
    ).resolves.toEqual({ outcome: 'sent' });
    await expect(received).resolves.toBe('ON');

    // The server moves.
    const moved = await deviceAt(second);
    devices.push(moved);
    await moved.publishAsync('plug/online', 'online', { retain: true, qos: 1 });
    await moved.publishAsync('plug/power', '99', { retain: true, qos: 1 });
    await store.updateServer(BROKER, { host: second.getHost(), port: second.getMappedPort(1883) });
    rig.broker.events.emit(MqttServerChangedEvent.EVENT_NAME, new MqttServerChangedEvent(BROKER));
    await power(99);

    await second.stop();
    await eventually(() => expect(model()?.interruption).toBe('broker_disconnected'), 20_000);
    expect(model()?.health).toMatchObject({ state: 'unreachable', reason: 'broker_disconnected' });
  }, 90_000);
});
