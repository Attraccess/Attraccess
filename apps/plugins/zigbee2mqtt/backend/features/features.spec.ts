import { EXPOSES, fakeDevice } from '../testing/devices.fixture';
import { FakeZ2m } from '../testing/fake-z2m.test-utils';
import { pause, until, Zigbee2MqttRig } from '../testing/rig.test-utils';
import { discover } from './discovery';
import { FirmwareUpdates } from './firmware';
import { closePairing, openPairing, pairingState } from './pairing';
import { pictureName, zigbee2mqttPicture } from './pictures';

const PLUG = '0x00158d0001111111';

describe('finding Zigbee2MQTT', () => {
  it('finds installations on several servers, below base topics of any depth', async () => {
    const rig = new Zigbee2MqttRig();
    const deep = new FakeZ2m(rig.broker, 2, 'house/floor/zigbee');
    rig.z2m.devices = [fakeDevice(PLUG, 'Saw plug', EXPOSES.plug)];
    rig.z2m.online();
    deep.online();
    rig.broker.down.add(3);
    const result = await discover(rig.context, [1, 2, 3], { connectMs: 100, waitMs: 30 });
    expect(result).toEqual({
      found: [
        { mqttServerId: 1, baseTopic: 'zigbee2mqtt', version: '2.14.4', deviceCount: 1 },
        { mqttServerId: 2, baseTopic: 'house/floor/zigbee', version: '2.14.4', deviceCount: 0 },
      ],
      unreachable: [3],
    });
    expect(rig.broker.subscriptionCount).toBe(0);
    deep.close();
    rig.z2m.close();
  });

  it('does not wait for a server that never answers, and lets go of what it accepts afterwards', async () => {
    const rig = new Zigbee2MqttRig();
    rig.z2m.online();
    const accept: (() => void)[] = [];
    const released = jest.fn();
    const subscribe = rig.broker.subscribe.bind(rig.broker);
    jest
      .spyOn(rig.broker, 'subscribe')
      .mockImplementation((serverId, filter, handler) =>
        serverId === 1
          ? subscribe(serverId, filter, handler)
          : new Promise((resolve) => accept.push(() => resolve({ unsubscribe: released }))),
      );
    const result = await discover(rig.context, [1, 2], { connectMs: 100, waitMs: 30 });
    expect(result.found.map((bridge) => bridge.baseTopic)).toEqual(['zigbee2mqtt']);
    expect(result.unreachable).toEqual([2]);
    for (const late of accept) late();
    await pause(10);
    expect(released).toHaveBeenCalledTimes(accept.length);
    rig.z2m.close();
  });
});

describe('a connection', () => {
  let rig: Zigbee2MqttRig;
  beforeEach(async () => {
    rig = new Zigbee2MqttRig();
    await rig.bridges.onModuleInit();
  });
  afterEach(() => rig.stop());

  it('says when nothing answers, and when the server cannot be used', async () => {
    const silent = await rig.bridges.create({ mqttServerId: 1, baseTopic: 'wrong' });
    await until(() => silent.status === 'no_answer');
    rig.broker.down.add(2);
    const away = await rig.bridges.create({ mqttServerId: 2, baseTopic: 'zigbee2mqtt' });
    await until(() => away.status === 'server_unreachable');
    expect(() => rig.bridges.assertKnown()).toThrow('not listed');
    // No connection can say anything: an empty list would say there are no devices.
    await expect(rig.provider.list()).rejects.toThrow('not listed');
    rig.broker.restore(2);
    await until(() => away.status !== 'server_unreachable');
  });

  it('is unique per server and base topic, and needs both', async () => {
    await rig.bridges.create({ mqttServerId: 1, baseTopic: 'zigbee2mqtt' });
    await expect(rig.bridges.create({ mqttServerId: 1, baseTopic: 'zigbee2mqtt/' })).rejects.toThrow('already');
    for (const [baseTopic, why] of [
      ['a/+', 'must not hold + or #'],
      ['/', 'empty or only slashes'],
      ['$SYS', 'must not start with $'],
      ['a//b', 'must not start with / or hold //'],
      ['/zigbee2mqtt', 'must not start with / or hold //'],
      ['x'.repeat(201), 'longer than 200 characters'],
    ]) {
      await expect(rig.bridges.create({ mqttServerId: 1, baseTopic })).rejects.toThrow(
        `base topic: it ${why.replace(/^(empty|longer)/, 'is $1')}`,
      );
    }
    await expect(rig.bridges.create({ mqttServerId: 99, baseTopic: 'x' })).rejects.toThrow('does not exist');
  });

  it('takes its devices with it when it is disconnected', async () => {
    rig.z2m.devices = [fakeDevice(PLUG, 'Saw plug', EXPOSES.plug)];
    rig.z2m.online();
    const connection = await rig.bridges.create({ mqttServerId: 1, baseTopic: 'zigbee2mqtt' });
    await until(() => connection.inventory !== null);
    const published = rig.broker.published.length;
    await rig.bridges.delete(connection.config.id);
    expect(rig.bridges.locate(PLUG)).toBeNull();
    expect(rig.broker.published).toHaveLength(published);
    expect(rig.broker.subscriptionCount).toBe(0);
  });
});

describe('pairing', () => {
  let rig: Zigbee2MqttRig;
  beforeEach(async () => {
    rig = new Zigbee2MqttRig();
    rig.z2m.devices = [fakeDevice(PLUG, 'Acme M1', EXPOSES.plug)];
    await rig.start();
  });
  afterEach(() => rig.stop());

  it('opens the network for at most 254 seconds and closes it again, as Zigbee2MQTT reports it', async () => {
    await openPairing(rig.connection);
    await until(() => pairingState(rig.connection, 0).open);
    expect(pairingState(rig.connection, 0).remainingSeconds).toBeGreaterThan(250);
    expect(rig.broker.published.at(-1)?.payload).toContain('"time":254');
    await closePairing(rig.connection);
    await until(() => !pairingState(rig.connection, 0).open);
  });

  it('lists who joined the running window when no time is asked for, also after it was extended', async () => {
    rig.z2m.join('0x00158d0003333333');
    await pause(10);
    await openPairing(rig.connection);
    await until(() => pairingState(rig.connection).open);
    const { since } = pairingState(rig.connection);
    rig.z2m.join('0x00158d0004444444');
    await pause(10);
    await openPairing(rig.connection);
    await pause();
    const state = pairingState(rig.connection);
    expect(state.since).toBe(since);
    expect(state.devices.map(({ deviceId }) => deviceId)).toEqual(['0x00158d0004444444']);
    expect(state.devices[0].joinedAt).toBeGreaterThanOrEqual(since);
    await closePairing(rig.connection);
    await until(() => !pairingState(rig.connection).open);
    expect(rig.connection.windowOpenedAt).toBeNull();
  });

  it('shows everyone who joins, with a name nobody has', async () => {
    const since = Date.now();
    const [second, third] = ['0x00158d0004444444', '0x00158d0005555555'];
    rig.z2m.join(second);
    rig.z2m.join(third, fakeDevice(third, third, EXPOSES.plug));
    await pause();
    expect(pairingState(rig.connection, since).devices).toEqual([
      expect.objectContaining({ deviceId: second, status: 'interviewing' }),
      expect.objectContaining({ deviceId: third, status: 'ready', suggestedName: 'Acme M1 2', model: 'M1' }),
    ]);
    rig.z2m.send('bridge/event', { type: 'device_interview', data: { ieee_address: second, status: 'failed' } });
    await pause();
    expect(pairingState(rig.connection, since).devices[0].status).toBe('failed');
  });

  it('shows a device again that joins again, after a failure or a removal', async () => {
    const address = '0x00158d0004444444';
    const joined = (since: number) => pairingState(rig.connection, since).devices.map(({ status }) => status);
    const event = (type: string, status?: string) =>
      rig.z2m.send('bridge/event', { type, data: { ieee_address: address, ...(status ? { status } : {}) } });

    event('device_joined');
    event('device_interview', 'failed');
    await pause();
    const retry = Date.now();
    event('device_joined');
    await pause();
    expect(joined(retry)).toEqual(['joined']);

    rig.z2m.join(address, fakeDevice(address, address, EXPOSES.plug));
    await pause();
    // Zigbee2MQTT does not read a device again that it has read.
    const rejoin = Date.now();
    event('device_joined');
    await pause();
    expect(joined(rejoin)).toEqual(['ready']);

    await rig.provider.remove(address);
    await pause();
    const again = Date.now();
    event('device_joined');
    await pause();
    expect(joined(again)).toEqual(['joined']);
  });

  it('shows what Zigbee2MQTT says when it cannot open the network', async () => {
    rig.z2m.errors.set('permit_join', 'adapter busy');
    await expect(openPairing(rig.connection)).rejects.toThrow('adapter busy');
  });
});

describe('firmware', () => {
  let rig: Zigbee2MqttRig;
  let firmware: FirmwareUpdates;
  beforeEach(async () => {
    rig = new Zigbee2MqttRig();
    rig.z2m.devices = [fakeDevice(PLUG, 'Saw plug', EXPOSES.plug, { ota: true })];
    await rig.start();
    firmware = new FirmwareUpdates(rig.bridges);
  });
  afterEach(() => {
    firmware.close();
    return rig.stop();
  });

  const published = () => rig.broker.published.filter(({ topic }) => topic.includes('ota_update'));

  it('checks, installs once and shows progress and the failure', async () => {
    await expect(firmware.check(PLUG)).resolves.toEqual({ available: false });
    await firmware.install(PLUG);
    rig.z2m.report('Saw plug', { update: { state: 'updating', progress: 35, remaining: 360 } });
    await pause();
    expect(firmware.state(PLUG)).toMatchObject({ state: 'updating', progress: 35, remainingSeconds: 360 });
    await expect(firmware.install(PLUG)).rejects.toThrow('running already');
    const { transaction } = JSON.parse(published()[1].payload) as { transaction: string };
    rig.z2m.send('bridge/response/device/ota_update/update', {
      data: {},
      status: 'error',
      error: 'device did not respond',
      transaction,
    });
    await pause();
    expect(firmware.state(PLUG)).toMatchObject({ error: 'device did not respond', updated: false });
    await firmware.abort(PLUG);
    expect(published().at(-1)?.topic).toBe('zigbee2mqtt/bridge/request/device/ota_update/update/abort');
    expect(published().some(({ topic }) => topic.includes('downgrade'))).toBe(false);
    rig.z2m.report('Saw plug', { update: { state: 'idle' } });
    await pause();
    expect(firmware.state(PLUG).error).toBeNull();
  });

  it('says an update was installed only as long as no other one is offered', async () => {
    await firmware.install(PLUG);
    const { transaction } = JSON.parse(published()[0].payload) as { transaction: string };
    rig.z2m.send('bridge/response/device/ota_update/update', { data: {}, status: 'ok', transaction });
    rig.z2m.report('Saw plug', { update: { state: 'idle' } });
    await pause();
    expect(firmware.state(PLUG)).toMatchObject({ updated: true, online: true });
    rig.z2m.report('Saw plug', { update: { state: 'available' } });
    await pause();
    expect(firmware.state(PLUG).updated).toBe(false);
  });

  it('is offered only for a device that has it', async () => {
    rig.z2m.devices = [fakeDevice(PLUG, 'Saw plug', EXPOSES.plug)];
    rig.z2m.list();
    await pause();
    expect(firmware.state(PLUG).supported).toBe(false);
    await expect(firmware.install(PLUG)).rejects.toThrow('no firmware updates');
  });
});

describe('product pictures', () => {
  const fetched = jest.fn<Promise<Response>, [string, RequestInit]>();
  const original = global.fetch;
  beforeEach(() => {
    fetched.mockReset();
    global.fetch = fetched as unknown as typeof fetch;
  });
  afterAll(() => (global.fetch = original));

  it('only ever ask the one site for one file, without following elsewhere', async () => {
    fetched.mockImplementation(async () => new Response('not found', { status: 404 }));
    await zigbee2mqttPicture('../../@evil.example/x?y#z', new AbortController().signal);
    for (const [address, options] of fetched.mock.calls) {
      const url = new URL(address);
      expect([url.host, url.search, url.hash]).toEqual(['www.zigbee2mqtt.io', '', '']);
      expect(url.pathname).toMatch(/^\/images\/devices\/[^/]+\.(png|jpg)$/);
      expect(options).toMatchObject({ redirect: 'error', headers: { 'User-Agent': 'Attraccess' } });
    }
    expect(pictureName('..')).toBeNull();
  });

  it('are not asked for at all when they are switched off', async () => {
    const rig = new Zigbee2MqttRig();
    rig.z2m.devices = [fakeDevice(PLUG, 'Saw plug', EXPOSES.plug)];
    await rig.start();
    expect((await rig.provider.describe(PLUG))?.picture).toEqual({ product: 'M1', logo: 'zigbee2mqtt' });
    await rig.bridges.setPictures(false);
    expect((await rig.provider.describe(PLUG))?.picture).toEqual({ logo: 'zigbee2mqtt' });
    const signal = new AbortController().signal;
    await expect(rig.provider.picture({ kind: 'product', key: 'M1', signal })).resolves.toBeNull();
    await expect(rig.provider.picture({ kind: 'logo', key: 'zigbee2mqtt', signal })).resolves.toBeTruthy();
    expect(fetched).not.toHaveBeenCalled();
    await rig.stop();
  });
});
