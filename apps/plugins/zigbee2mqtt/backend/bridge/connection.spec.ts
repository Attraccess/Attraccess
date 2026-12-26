import { discover } from '../features/discovery';
import { EXPOSES, fakeDevice } from '../testing/devices.fixture';
import { pause, until, Zigbee2MqttRig } from '../testing/rig.test-utils';
import * as messages from '../z2m/messages';
import { MAX_NAMES, MAX_PROPERTIES } from './connection';
import { MAX_JOINS } from './joins';
import type { BridgeChange } from './model';

const PLUG = '0x00158d0001111111';
const address = (index: number) => `0x${String(index).padStart(16, '0')}`;

describe('what is heard of an installation', () => {
  let rig: Zigbee2MqttRig;
  beforeEach(() => {
    rig = new Zigbee2MqttRig();
    rig.z2m.devices = [fakeDevice(PLUG, 'Saw plug', EXPOSES.plug)];
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await rig.stop();
  });

  it('is complete at a server that replays kept messages only to exact topics, also after an outage', async () => {
    rig.broker.exactReplayOnly = true;
    await rig.start();
    expect(rig.connection.inventory?.devices.map(({ name }) => name)).toEqual(['Saw plug']);
    rig.broker.lose(1);
    rig.z2m.devices[0].friendly_name = 'Table saw';
    rig.z2m.list();
    rig.broker.restore(1);
    await until(() => rig.connection.online);
    await until(() => rig.connection.inventory?.devices[0].name === 'Table saw');
  });

  it('counts once, also what arrives through an exact subscription', async () => {
    await rig.start();
    const changes: BridgeChange[] = [];
    rig.connection.on((change) => changes.push(change));
    rig.z2m.join('0x00158d0004444444');
    await rig.connection.request('device/rename', { from: 'Saw plug', to: 'Table saw' });
    rig.z2m.offline();
    await pause();
    const count = (kind: BridgeChange['kind']) => changes.filter((change) => change.kind === kind).length;
    expect([count('join'), count('request'), count('response'), count('link')]).toEqual([2, 1, 1, 1]);
  });

  it('is asked for again when only some of the subscriptions were accepted', async () => {
    const subscribe = rig.broker.subscribe.bind(rig.broker);
    let refused = 0;
    jest.spyOn(rig.broker, 'subscribe').mockImplementation(async (serverId, filter, handler) => {
      if (filter.endsWith('bridge/devices') && refused++ === 0) throw new Error('not connected');
      return subscribe(serverId, filter, handler);
    });
    await rig.start();
    expect(rig.broker.subscriptionCount).toBe(5);
  });

  it('is not read again while it is repeated, but by a connection that is new', async () => {
    const read = jest.spyOn(messages, 'readDevices');
    await rig.start();
    const { calls } = read.mock;
    const before = calls.length;
    for (let round = 0; round < 3; round += 1) rig.z2m.list();
    rig.broker.lose(1);
    rig.broker.restore(1);
    await until(() => rig.connection.online);
    expect(calls).toHaveLength(before);
    // Nothing of this is known any more, although the message is the same.
    await rig.bridges.delete(rig.connection.config.id);
    await rig.bridges.create({ mqttServerId: 1, baseTopic: 'zigbee2mqtt' });
    await until(() => rig.connection.inventory?.devices.length === 1);
  });

  it('keeps a device that did not change as it was', async () => {
    await rig.start();
    const [plug] = rig.connection.inventory?.devices ?? [];
    rig.z2m.devices.push(fakeDevice('0x00158d0002222222', 'Button', EXPOSES.button));
    rig.z2m.list();
    await until(() => rig.connection.inventory?.devices.length === 2);
    expect(rig.connection.inventory?.devices[0]).toBe(plug);
  });

  it('fills no memory without an end', async () => {
    await rig.start();
    for (let index = 0; index < MAX_NAMES + 50; index += 1) {
      rig.z2m.send(`made up ${index}/availability`, 'offline');
      rig.z2m.send(`made up ${index}`, { state: 'ON' });
    }
    rig.z2m.send('a//b/availability', 'offline');
    rig.z2m.send(`${'x'.repeat(501)}/availability`, 'offline');
    rig.z2m.send('Saw plug/availability', 'offline');
    rig.z2m.report('Saw plug', Object.fromEntries(Array.from({ length: 600 }, (_, index) => [`p${index}`, index])));
    for (let index = 0; index < MAX_JOINS + 50; index += 1) {
      rig.z2m.send('bridge/event', { type: 'device_joined', data: { ieee_address: address(index) } });
    }
    rig.z2m.send('bridge/event', { type: 'device_joined', data: { ieee_address: 'none' } });
    await pause(200);
    const { availability, states, joins, heard } = rig.connection;
    // What Zigbee2MQTT lists has room even then.
    expect(availability.get('Saw plug')).toBe(false);
    expect(Object.keys(states.get('Saw plug') ?? {})).toHaveLength(MAX_PROPERTIES);
    expect(availability.has('a//b')).toBe(false);
    expect(Math.max(availability.size, states.size, heard.size)).toBeLessThanOrEqual(MAX_NAMES + 1);
    expect(joins.all()).toHaveLength(MAX_JOINS);
    expect(joins.all().at(-1)?.ieee).toBe(address(MAX_JOINS + 49));
  });
});

it('finds an installation at the default base topic at such a server', async () => {
  const rig = new Zigbee2MqttRig();
  rig.broker.exactReplayOnly = true;
  rig.z2m.online();
  const { found } = await discover(rig.context, [1], { connectMs: 100, waitMs: 30 });
  expect(found.map(({ baseTopic }) => baseTopic)).toEqual(['zigbee2mqtt']);
  expect(rig.broker.subscriptionCount).toBe(0);
  rig.z2m.close();
});
