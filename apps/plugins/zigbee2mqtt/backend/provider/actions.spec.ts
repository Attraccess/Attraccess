import type { DeviceActionRequest } from '@attraccess/plugins-backend-sdk';
import { EXPOSES, fakeDevice } from '../testing/devices.fixture';
import { pause, until, Zigbee2MqttRig } from '../testing/rig.test-utils';

const PLUG = '0x00158d0001111111';
const COVER = '0x00158d0002222222';
const LAMP = '0x00158d0003333333';
const [CONFIRMED, UNCONFIRMED] = [{ outcome: 'confirmed' }, { outcome: 'unconfirmed', reason: 'timeout' }];

describe('what confirms an action', () => {
  let rig: Zigbee2MqttRig;
  beforeEach(async () => {
    rig = new Zigbee2MqttRig();
    rig.z2m.devices = [
      fakeDevice(PLUG, 'Plug', EXPOSES.plug),
      fakeDevice(COVER, 'Cover', EXPOSES.cover),
      fakeDevice(LAMP, 'Lamp', EXPOSES.colorLight),
    ];
    await rig.start();
  });
  afterEach(() => rig.stop());

  const NAMES: Record<string, string> = { [PLUG]: 'Plug', [COVER]: 'Cover', [LAMP]: 'Lamp' };
  /** Starts an action; the device then only says what the test lets it say. */
  async function started(deviceId: string, action: string, args: DeviceActionRequest['arguments'] = {}) {
    rig.z2m.silent = true;
    const result = rig.provider.execute({
      deviceId,
      part: 'main',
      action,
      arguments: args,
      origin: 'flow',
      executionId: '00000000-0000-4000-8000-000000000001',
      correlationId: null,
      flow: null,
    });
    await pause(5);
    return { result, says: (values: Record<string, unknown>) => rig.z2m.report(NAMES[deviceId], values) };
  }
  async function known(name: string, values: Record<string, unknown>) {
    rig.z2m.report(name, values);
    await until(() => rig.connection.states.has(name));
  }

  it('is never a value the broker kept', async () => {
    const { result } = await started(PLUG, 'on');
    // A subscription of anybody else at the same server makes the broker send what it keeps.
    rig.z2m.send('Plug', { state: 'ON' }, true);
    rig.broker.deliver(1, 'zigbee2mqtt/Plug', '', true);
    await expect(result).resolves.toEqual(CONFIRMED);
    rig.z2m.send('Plug', { state: 'OFF' }, true);
    await pause(5);
    const second = await started(PLUG, 'off');
    await rig.context.mqtt.subscribe(1, 'zigbee2mqtt/Plug', () => undefined);
    await expect(second.result).resolves.toEqual(UNCONFIRMED);
  });

  it('is sent once, and not again after an outage', async () => {
    const { result } = await started(PLUG, 'toggle');
    rig.broker.lose(1);
    await expect(result).resolves.toMatchObject({ outcome: 'unconfirmed' });
    rig.broker.restore(1);
    await until(() => rig.connection.online);
    await pause();
    const sent = rig.broker.published.filter(({ topic }) => topic.endsWith('/set'));
    expect(sent).toEqual([expect.objectContaining({ payload: '{"state":"TOGGLE"}', qos: 0 })]);
  });

  it('may still arrive when the server does not acknowledge the message', async () => {
    const publish = rig.broker.publish.bind(rig.broker);
    const late = Object.assign(new Error('no acknowledgement'), { name: 'MqttAcknowledgementTimeoutError' });
    const spy = jest.spyOn(rig.broker, 'publish').mockImplementation(async (...args) => {
      await publish(...args);
      throw late;
    });
    const { result, says } = await started(PLUG, 'on');
    says({ state: 'ON' });
    await expect(result).resolves.toEqual(CONFIRMED);
    await expect((await started(PLUG, 'off')).result).resolves.toEqual(UNCONFIRMED);
    // Nobody can say that this one did not happen.
    spy.mockRejectedValue(new Error('not connected'));
    await expect((await started(PLUG, 'off')).result).resolves.toMatchObject({ outcome: 'unreachable' });
  });

  it('is the other state after a toggle, not one that is repeated', async () => {
    await known('Plug', { state: 'OFF' });
    const repeated = await started(PLUG, 'toggle');
    repeated.says({ power: 3 });
    await expect(repeated.result).resolves.toEqual(UNCONFIRMED);
    const changed = await started(PLUG, 'toggle');
    changed.says({ power: 3 });
    changed.says({ state: 'ON' });
    await expect(changed.result).resolves.toEqual(CONFIRMED);
  });

  it('is a cover that moves or is there already, not one that repeats where it is', async () => {
    await known('Cover', { state: 'CLOSE', position: 30 });
    const still = await started(COVER, 'close');
    still.says({ linkquality: 80 });
    await expect(Promise.race([still.result, pause(100)])).resolves.toBeUndefined();
    still.says({ position: 20 });
    await expect(still.result).resolves.toEqual(CONFIRMED);

    const turned = await started(COVER, 'open');
    turned.says({ state: 'OPEN' });
    await expect(turned.result).resolves.toEqual(CONFIRMED);

    await known('Cover', { state: 'CLOSE', position: 0 });
    await pause(5);
    const there = await started(COVER, 'close');
    there.says({});
    await expect(there.result).resolves.toEqual(CONFIRMED);
    const stopped = await started(COVER, 'stop');
    stopped.says({});
    await expect(stopped.result).resolves.toEqual(CONFIRMED);
  });

  it('is a color temperature that is close to the one sent, or a new one', async () => {
    await known('Lamp', { color_temp: 400 });
    const old = await started(LAMP, 'color_temp', { color_temp: 4000 });
    old.says({ brightness: 10 });
    await expect(old.result).resolves.toEqual(UNCONFIRMED);
    const near = await started(LAMP, 'color_temp', { color_temp: 4000 });
    near.says({ color_temp: 253 });
    await expect(near.result).resolves.toEqual(CONFIRMED);
    // Set to what it is.
    const same = await started(LAMP, 'color_temp', { color_temp: 4000 });
    same.says({});
    await expect(same.result).resolves.toEqual(CONFIRMED);
  });

  it('is a color that is close to the one sent, or a new one, also when it is set twice', async () => {
    await known('Lamp', { color: { x: 0.15, y: 0.06 } });
    const old = await started(LAMP, 'color', { color: '#ff0000' });
    old.says({ brightness: 10 });
    await expect(old.result).resolves.toEqual(UNCONFIRMED);
    for (let round = 0; round < 2; round += 1) {
      const red = await started(LAMP, 'color', { color: '#ff0000' });
      red.says({ color: { x: 0.69, y: 0.305 } });
      await expect(red.result).resolves.toEqual(CONFIRMED);
    }
  });

  it('is no answer to a read that was kept or came with an outage', async () => {
    await known('Plug', { power: 5 });
    rig.z2m.silent = true;
    rig.z2m.send('Plug', { power: 5 }, true);
    await pause(5);
    const asked = rig.provider.read({ deviceId: PLUG, part: 'main', state: 'power', timeoutMs: 5_000 });
    await pause(5);
    rig.broker.lose(1);
    rig.broker.restore(1);
    await expect(asked).resolves.toMatchObject({ available: false });
  });

  it('reads what the device answers, not what was repeated before that', async () => {
    await known('Plug', { power: 5 });
    rig.z2m.silent = true;
    const asked = rig.provider.read({ deviceId: PLUG, part: 'main', state: 'power', timeoutMs: 20_000 });
    await pause(5);
    rig.z2m.report('Plug', { voltage: 230 });
    await pause(5);
    rig.z2m.report('Plug', { power: 7 });
    await expect(asked).resolves.toMatchObject({ available: true, value: 7 });
  });
});
