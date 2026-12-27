import type { DeviceActionRequest, DeviceObserver } from '@attraccess/plugins-backend-sdk';
import { EXPOSES, fakeDevice } from '../testing/devices.fixture';
import { COORDINATOR, FakeZ2m } from '../testing/fake-z2m.test-utils';
import { pause, until, Zigbee2MqttRig } from '../testing/rig.test-utils';

const PLUG = '0x00158d0001111111';
const BUTTON = '0x00158d0002222222';

const request = (action: string, more: Partial<DeviceActionRequest> = {}): DeviceActionRequest => ({
  deviceId: PLUG,
  part: 'main',
  action,
  arguments: {},
  origin: 'flow',
  executionId: '00000000-0000-4000-8000-000000000001',
  correlationId: null,
  flow: null,
  ...more,
});

function observer() {
  const events: unknown[] = [];
  const readings: { state: string; value: unknown; live: boolean }[] = [];
  const heard: DeviceObserver = {
    snapshot: () => undefined,
    settled: () => undefined,
    readings: (changes, { live }) =>
      readings.push(...changes.map(({ state, reading }) => ({ state, value: reading.value, live }))),
    health: () => undefined,
    event: (occurrence) => events.push(occurrence.data['action']),
    device: () => undefined,
    interrupted: () => undefined,
  };
  return { heard, events, readings };
}

describe('Zigbee devices', () => {
  let rig: Zigbee2MqttRig;
  const sent = () => rig.broker.published.filter(({ topic }) => /\/(set|get)$/.test(topic));

  beforeEach(async () => {
    rig = new Zigbee2MqttRig();
    rig.z2m.devices = [fakeDevice(PLUG, 'Saw plug', EXPOSES.plug), fakeDevice(BUTTON, 'Button', EXPOSES.button)];
    await rig.start();
  });
  afterEach(() => rig.stop());

  it('are all there without being added, and follow what changes in Zigbee2MQTT', async () => {
    expect((await rig.provider.list()).map(({ id, name }) => [id, name])).toEqual([
      [PLUG, 'Saw plug'],
      [BUTTON, 'Button'],
    ]);
    await rig.provider.rename(PLUG, 'Table saw');
    expect((await rig.provider.list()).map(({ name }) => name)).toEqual(['Table saw', 'Button']);
    await rig.provider.remove(BUTTON);
    expect(await rig.provider.describe(BUTTON)).toBeNull();
  });

  it('show why Zigbee2MQTT refused to rename or delete, and take no name that is another topic', async () => {
    rig.z2m.errors.set('device/rename', "friendly_name 'x' is already in use");
    rig.z2m.errors.set('device/remove', 'Failed to remove device');
    await expect(rig.provider.rename(PLUG, 'x')).rejects.toThrow('already in use');
    await expect(rig.provider.remove(PLUG)).rejects.toThrow('Failed to remove device');
    for (const name of ['a/b', 'a+', '#', 'bridge/x', ' ']) {
      await expect(rig.provider.rename(PLUG, name)).rejects.toThrow('does not take this name');
    }
  });

  it('refuse a name as wrong input, in both languages where the words are the plugins own', async () => {
    await expect(rig.provider.rename(PLUG, '123')).rejects.toMatchObject({
      status: 400,
      response: { text: { de: expect.stringContaining('nur aus Ziffern') } },
    });
    rig.z2m.errors.set('device/rename', "friendly_name 'x' is already in use");
    const refused = await rig.provider.rename(PLUG, 'x').catch((error: unknown) => error);
    expect(refused).toMatchObject({ status: 400, message: "friendly_name 'x' is already in use" });
    expect((refused as { getResponse(): object }).getResponse()).not.toHaveProperty('text');
    rig.z2m.offline();
    await pause();
    await expect(rig.provider.rename(PLUG, 'Table saw')).rejects.toMatchObject({
      status: 502,
      response: { text: { de: 'Zigbee2MQTT ist nicht erreichbar.' } },
    });
  });

  it('say why a name is not taken', async () => {
    for (const [name, why] of [
      ['a/b', 'must not hold /, + or #'],
      ['123', 'only digits'],
      ['set', 'reserves the word "set"'],
      ['availability', 'reserves the word "availability"'],
      ['x'.repeat(101), 'longer than 100 characters'],
    ]) {
      await expect(rig.provider.rename(PLUG, name)).rejects.toThrow(why);
    }
  });

  it('stay while another connection cannot say what it has, but nobody is called gone then', async () => {
    const wrong = await rig.bridges.create({ mqttServerId: 1, baseTopic: 'wrong' });
    rig.broker.down.add(2);
    await rig.bridges.create({ mqttServerId: 2, baseTopic: 'zigbee2mqtt' });
    await until(() => wrong.status === 'no_answer');
    expect((await rig.provider.list()).map(({ id }) => id)).toEqual([PLUG, BUTTON]);
    await expect(rig.provider.describe(PLUG)).resolves.toMatchObject({ health: { state: 'reachable' } });
    await expect(rig.provider.describe('0x00158d0009999999')).rejects.toThrow('not listed');

    const gone: unknown[] = [];
    const interrupted: string[] = [];
    const { heard } = observer();
    rig.provider.observe(PLUG, {
      ...heard,
      device: (device) => gone.push(device),
      interrupted: (reason) => interrupted.push(reason),
    });
    await pause();
    rig.z2m.devices = [rig.z2m.devices[1]];
    rig.z2m.list();
    await pause();
    // It may be on the installation that is not heard.
    expect(interrupted).toEqual(['provider_unavailable']);
    expect(gone).not.toContain(null);
  });

  it('are confirmed by the report of the device, with one message', async () => {
    await expect(rig.provider.execute(request('on'))).resolves.toEqual({ outcome: 'confirmed' });
    await expect(rig.provider.execute(request('toggle'))).resolves.toEqual({ outcome: 'confirmed' });
    expect(sent().map(({ topic, payload }) => [topic, payload])).toEqual([
      ['zigbee2mqtt/Saw plug/set', '{"state":"ON"}'],
      ['zigbee2mqtt/Saw plug/set', '{"state":"TOGGLE"}'],
    ]);
  });

  it('say when nothing confirms an action, or nothing could be sent', async () => {
    rig.z2m.silent = true;
    await expect(rig.provider.execute(request('on'))).resolves.toMatchObject({ outcome: 'unconfirmed' });
    rig.z2m.offline();
    await until(() => !rig.connection.online);
    await expect(rig.provider.execute(request('on'))).resolves.toMatchObject({ outcome: 'unreachable' });
    expect(sent()).toHaveLength(1);
  });

  it('name the MQTT server, not Zigbee2MQTT, when the server is away', async () => {
    rig.z2m.silent = true;
    const waiting = rig.provider.execute(request('on'));
    await pause(10);
    rig.broker.lose(1);
    await expect(waiting).resolves.toEqual({ outcome: 'unconfirmed', reason: 'broker_unreachable' });
    await expect(rig.provider.execute(request('on'))).resolves.toEqual({
      outcome: 'unreachable',
      reason: 'broker_unreachable',
    });
    rig.broker.restore(1);
    rig.z2m.offline();
    await until(() => rig.connection.status === 'offline');
    await expect(rig.provider.execute(request('on'))).resolves.toEqual({
      outcome: 'unreachable',
      reason: 'bridge_offline',
    });
  });

  it('are not asked for anything while they are disabled', async () => {
    rig.z2m.devices[0].disabled = true;
    rig.z2m.list();
    await pause();
    await expect(
      rig.provider.read({ deviceId: PLUG, part: 'main', state: 'power', timeoutMs: 1_000 }),
    ).resolves.toMatchObject({ available: false, reason: 'disabled_in_zigbee2mqtt' });
    await expect(rig.provider.execute(request('on'))).resolves.toEqual({
      outcome: 'refused',
      reason: 'disabled_in_zigbee2mqtt',
    });
    expect(sent()).toHaveLength(0);
  });

  it('show no old value as current while Zigbee2MQTT publishes no JSON', async () => {
    rig.z2m.report('Saw plug', { power: 12 });
    await pause();
    const { heard, readings } = observer();
    rig.provider.observe(PLUG, heard);
    await pause();
    rig.z2m.output = 'attribute';
    rig.z2m.info();
    await pause();
    expect(readings.filter(({ state }) => state === 'power')).toEqual([{ state: 'power', value: null, live: false }]);
    await expect(
      rig.provider.read({ deviceId: PLUG, part: 'main', state: 'power', timeoutMs: 1_000 }),
    ).resolves.toMatchObject({ available: false, reason: 'json_disabled' });
    expect(sent()).toHaveLength(0);
  });

  it('send an own message as it is written, and nothing that is no JSON object', async () => {
    const raw = (message: string) => rig.provider.execute(request('send_message', { arguments: { message } }));
    await expect(raw('{"countdown":5}')).resolves.toEqual({ outcome: 'sent' });
    await expect(raw('[1]')).resolves.toMatchObject({ outcome: 'refused' });
    await expect(raw('on')).resolves.toMatchObject({ outcome: 'refused' });
    expect(sent()).toHaveLength(1);
  });

  it('report every button press once, also twice in a row, and nothing that was kept', async () => {
    rig.z2m.send('Button', { action: 'hold' }, true);
    const { heard, events } = observer();
    rig.provider.observe(BUTTON, heard);
    await pause();
    rig.z2m.report('Button', { action: 'single' });
    rig.z2m.report('Button', { action: 'single' });
    rig.z2m.report('Button', { action: '' });
    rig.z2m.report('Button', { battery: 80 });
    await pause();
    expect(events).toEqual(['single', 'single']);
    // Neither a restart of the API nor the broker's kept message presses the button.
    await rig.restart();
    const again = observer();
    rig.provider.observe(BUTTON, again.heard);
    await pause();
    expect(again.events).toEqual([]);
  });

  it('hear only their own installation, also when another one uses the same name', async () => {
    const other = new FakeZ2m(rig.broker, 2, 'zigbee2mqtt');
    other.devices = [fakeDevice('0x00158d0007777777', 'Button', EXPOSES.button)];
    other.online();
    await rig.bridges.create({ mqttServerId: 2, baseTopic: 'zigbee2mqtt' });
    await until(() => rig.bridges.all()[1].inventory !== null);
    const { heard, events } = observer();
    rig.provider.observe(BUTTON, heard);
    await pause();
    other.report('Button', { action: 'single' });
    await pause();
    expect(events).toEqual([]);
    rig.z2m.report('Button', { action: 'double' });
    await pause();
    expect(events).toEqual(['double']);
    other.close();
  });

  it('take what Zigbee2MQTT repeats when it starts as no news', async () => {
    rig.z2m.report('Saw plug', { state: 'ON' });
    const { heard, readings } = observer();
    rig.provider.observe(PLUG, heard);
    await pause();
    rig.z2m.offline();
    rig.z2m.send('bridge/state', { state: 'online' }, true);
    rig.z2m.report('Saw plug', { state: 'ON' });
    await pause();
    rig.z2m.report('Saw plug', { state: 'OFF' });
    await pause();
    expect(readings.filter(({ state }) => state === 'on')).toEqual([
      { state: 'on', value: true, live: false },
      { state: 'on', value: false, live: true },
    ]);
  });

  it('ask the device for a value now', async () => {
    rig.z2m.report('Saw plug', { power: 12 });
    await pause();
    const read = { deviceId: PLUG, part: 'main', state: 'power', timeoutMs: 2_000 };
    await expect(rig.provider.read(read)).resolves.toMatchObject({ available: true, value: 12 });
    expect(sent().at(-1)).toMatchObject({ topic: 'zigbee2mqtt/Saw plug/get', payload: '{"power":""}' });
    rig.z2m.silent = true;
    await expect(rig.provider.read({ ...read, timeoutMs: 1_000 })).resolves.toMatchObject({
      available: false,
      reason: 'timeout',
    });
  });

  it('say when a report was about something else, so that it is no answer of the device', async () => {
    rig.z2m.report('Saw plug', { state: 'OFF', power: 12 });
    await pause();
    rig.z2m.silent = true;
    const read = () => rig.provider.read({ deviceId: PLUG, part: 'main', state: 'on', timeoutMs: 4_000 });
    const asked = async (...reports: Record<string, unknown>[]) => {
      const reading = read();
      await pause(5);
      for (const report of reports) rig.z2m.report('Saw plug', report);
      return reading;
    };
    expect(await asked({ power: 30 })).toMatchObject({ available: true, value: false, freshness: 'unknown' });
    expect(await asked({ state: 'OFF' })).toMatchObject({ value: false, freshness: 'fresh' });
    expect(await asked({ power: 40 }, { state: 'OFF' })).toMatchObject({ value: false, freshness: 'fresh' });
    expect(await asked({ state: 'ON', power: 50 })).toMatchObject({ value: true, freshness: 'fresh' });
  });

  it('are unreachable while the server is away, unknown while only Zigbee2MQTT is', async () => {
    const health = async () => (await rig.provider.describe(PLUG))?.health;
    rig.z2m.offline();
    await until(() => rig.connection.status === 'offline');
    expect(await health()).toMatchObject({ state: 'unknown', reason: 'bridge_offline' });
    rig.broker.lose(1);
    expect(await health()).toMatchObject({ state: 'unreachable', reason: 'broker_unreachable' });
    // A disabled one never comes back by itself, so nobody could tell that it is over.
    rig.connection.inventory?.devices.forEach((device) => (device.disabled = device.ieee === BUTTON));
    expect((await rig.provider.describe(BUTTON))?.health).toMatchObject({ state: 'unknown' });
    // Nothing is claimed before Zigbee2MQTT answers again.
    rig.broker.restore(1);
    expect((await health())?.state).not.toBe('unreachable');
  });

  it('say where they are heard, by the name they have now', async () => {
    const address = async () => (await rig.provider.describe(PLUG))?.mqttAddress;
    expect(await address()).toEqual({ serverId: 1, topic: 'zigbee2mqtt/Saw plug' });
    await rig.provider.rename(PLUG, 'Table saw');
    await until(() => rig.z2m.devices[0].friendly_name === 'Table saw');
    await pause();
    expect(await address()).toEqual({ serverId: 1, topic: 'zigbee2mqtt/Table saw' });
  });

  it('sleep or are unreachable only when Zigbee2MQTT says they are away', async () => {
    const health = async () => (await rig.provider.describe(PLUG))?.health.state;
    expect(await health()).toBe('reachable');
    rig.z2m.send('Saw plug/availability', { state: 'offline' }, true);
    await pause();
    expect(await health()).toBe('unreachable');
    rig.z2m.devices[0].power_source = 'Battery';
    rig.z2m.list();
    await pause();
    expect(await health()).toBe('sleeping');
    expect(await rig.provider.describe(PLUG)).toHaveProperty('sleeps', true);
    rig.z2m.send('Saw plug/availability', 'online', true);
    await pause();
    expect(await health()).toBe('reachable');
  });

  it('warn about a low battery, a failed interview and settings that hide every value', async () => {
    rig.z2m.report('Button', { battery: 7 });
    rig.z2m.output = 'attribute';
    rig.z2m.info();
    rig.z2m.devices[1].interview_state = 'FAILED';
    rig.z2m.list();
    await pause();
    const button = await rig.provider.describe(BUTTON);
    expect(button?.attention?.map(({ key }) => key)).toEqual(['battery_low', 'json_disabled', 'interview_failed']);
    expect(button?.health.state).toBe('faulted');
  });

  it('are described while the broker is away, also after a restart', async () => {
    await pause(250);
    rig.broker.down.add(1);
    await rig.restart();
    expect(await rig.provider.describe(PLUG)).toMatchObject({
      name: 'Saw plug',
      health: { state: 'unreachable', reason: 'broker_unreachable' },
    });
    expect(await rig.provider.list()).toHaveLength(2);
  });

  it('are loaded completely in a large installation', async () => {
    rig.z2m.devices = Array.from({ length: 300 }, (_, index) =>
      fakeDevice(`0x00158d00${String(index).padStart(8, '0')}`, `Plug ${index}`, EXPOSES.plug),
    );
    rig.z2m.list();
    for (const [index, device] of rig.z2m.devices.entries()) {
      rig.z2m.report(device.friendly_name, { power: index });
    }
    await pause(200);
    expect(await rig.provider.list()).toHaveLength(300);
    expect(rig.connection.states.size).toBeGreaterThanOrEqual(300);
  });

  it('offer what the members of a group share', async () => {
    const lamp = '0x00158d0003333333';
    rig.z2m.devices.push(fakeDevice(lamp, 'Lamp', EXPOSES.colorLight));
    rig.z2m.groups = [
      { id: 3, friendly_name: 'Bench', members: [PLUG, lamp].map((ieee_address) => ({ ieee_address, endpoint: 9 })) },
    ];
    rig.z2m.list();
    await pause();
    const id = `group-${COORDINATOR}-3`;
    const group = await rig.provider.describe(id);
    expect(group).toMatchObject({ removable: false, renamable: false });
    expect(group?.parts[0].actions.map(({ key }) => key)).toEqual(['on', 'off', 'toggle', 'send_message']);
    await expect(rig.provider.execute(request('off', { deviceId: id }))).resolves.toEqual({ outcome: 'confirmed' });
    expect(sent().at(-1)?.topic).toBe('zigbee2mqtt/Bench/set');
  });

  it('leave no subscription behind when the plugin stops', async () => {
    await rig.stop();
    expect(rig.broker.subscriptionCount).toBe(0);
  });
});
