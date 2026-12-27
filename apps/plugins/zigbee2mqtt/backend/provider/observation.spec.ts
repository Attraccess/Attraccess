import type { DeviceObserver } from '@attraccess/plugins-backend-sdk';
import { EXPOSES, fakeDevice } from '../testing/devices.fixture';
import { FakeZ2m } from '../testing/fake-z2m.test-utils';
import { pause, until, Zigbee2MqttRig } from '../testing/rig.test-utils';

const PLUG = '0x00158d0001111111';
const BUTTON = '0x00158d0002222222';

/** Everything an observer is told, in order. */
function watched() {
  const heard: unknown[][] = [];
  const tell =
    (kind: string) =>
    (...args: unknown[]) =>
      void heard.push([kind, ...args]);
  const observer = Object.fromEntries(
    ['snapshot', 'settled', 'readings', 'health', 'event', 'device', 'interrupted'].map((kind) => [kind, tell(kind)]),
  ) as unknown as DeviceObserver;
  const power = () =>
    heard.flatMap(([kind, changes, options]) =>
      kind === 'readings'
        ? (changes as { state: string; reading: { value: unknown } }[])
            .filter(({ state }) => state === 'power')
            .map(({ reading }) => [reading.value, (options as { live: boolean }).live])
        : [],
    );
  return { observer, heard, power, kinds: () => heard.map(([kind]) => kind) };
}

describe('an observed Zigbee device', () => {
  let rig: Zigbee2MqttRig;
  let barn: FakeZ2m;
  beforeEach(async () => {
    rig = new Zigbee2MqttRig();
    rig.z2m.devices = [fakeDevice(PLUG, 'Saw plug', EXPOSES.plug), fakeDevice(BUTTON, 'Button', EXPOSES.button)];
    await rig.start();
    barn = new FakeZ2m(rig.broker, 2);
  });
  afterEach(async () => {
    barn.close();
    await rig.stop();
  });

  const connectBarn = async () => {
    barn.online();
    const connection = await rig.bridges.create({ mqttServerId: 2, baseTopic: 'zigbee2mqtt' });
    await until(() => connection.online && connection.inventory !== null);
    await pause(60);
    return connection;
  };

  it('forgets what a device said that does not answer, and starts with the next report', async () => {
    rig.z2m.report('Saw plug', { state: 'ON', power: 40 });
    const { observer, heard, power } = watched();
    rig.provider.observe(PLUG, observer);
    await pause();
    rig.z2m.send('Saw plug/availability', { state: 'offline' }, true);
    await pause();
    expect(power()).toEqual([[null, false]]);
    expect(heard.at(-1)?.[1]).toContainEqual({
      part: 'main',
      state: 'power',
      reading: expect.objectContaining({
        available: false,
        reason: 'device_unreachable',
        lastKnown: expect.objectContaining({ value: 40 }),
      }),
    });
    // The report comes before Zigbee2MQTT says that the device is back.
    rig.z2m.report('Saw plug', { power: 50 });
    await pause();
    rig.z2m.send('Saw plug/availability', { state: 'online' }, true);
    await pause();
    expect(power()).toEqual([
      [null, false],
      [50, true],
    ]);
    expect(heard.at(-1)).toMatchObject(['health', { state: 'reachable' }]);
  });

  it('says since when a value is as it is: one that is only repeated may be from before the device was away', async () => {
    rig.z2m.report('Saw plug', { state: 'ON', power: 40 });
    // The first value may be cached from long ago; one that changed is new.
    expect((await rig.provider.describe(PLUG)) && rig.connection.reported.get('Saw plug')?.get('state')).toBeNull();
    rig.z2m.report('Saw plug', { state: 'OFF' });
    const { observer, heard } = watched();
    rig.provider.observe(PLUG, observer);
    await pause();
    rig.z2m.send('Saw plug/availability', { state: 'offline' }, true);
    await pause(5);
    const back = Date.now();
    rig.z2m.send('Saw plug/availability', { state: 'online' }, true);
    // Zigbee2MQTT repeats what it has cached with every report.
    rig.z2m.report('Saw plug', { power: 50 });
    await pause();
    const last = (state: string) =>
      heard
        .flatMap(([kind, changes]) =>
          kind === 'readings' ? (changes as { state: string; reading: { observedAt: string } }[]) : [],
        )
        .filter((change) => change.state === state)
        .at(-1)?.reading.observedAt as string;
    expect(Date.parse(last('on'))).toBeLessThan(back);
    expect(Date.parse(last('power'))).toBeGreaterThanOrEqual(back);
    const asked = await rig.provider.read({ deviceId: PLUG, part: 'main', state: 'on', timeoutMs: 1_000 });
    expect(Date.parse(asked.observedAt as string)).toBeGreaterThanOrEqual(back);
  });

  it('is told nothing that was kept, and nothing when the server is back', async () => {
    rig.z2m.send('Button', { action: 'hold', battery: 80 }, true);
    const { observer, heard, kinds } = watched();
    rig.provider.observe(BUTTON, observer);
    await pause();
    rig.z2m.report('Button', { action: 'single' });
    await pause();
    expect(kinds().filter((kind) => kind === 'event')).toHaveLength(1);
    rig.broker.lose(1);
    rig.broker.restore(1);
    await until(() => kinds().filter((kind) => kind === 'snapshot').length === 2);
    await pause();
    expect(kinds().filter((kind) => kind === 'event')).toHaveLength(1);
    const live = heard.filter(([kind, , options]) => kind === 'readings' && (options as { live: boolean }).live);
    // The one battery value of the press, before the outage.
    expect(live.length).toBeLessThanOrEqual(1);
  });

  it('does not look again when the list of another installation changes', async () => {
    await connectBarn();
    const { observer, kinds } = watched();
    rig.provider.observe(PLUG, observer);
    await pause();
    const looked = jest.spyOn(rig.bridges, 'locate');
    barn.devices.push(fakeDevice('0x00158d0003333333', 'Lamp', EXPOSES.colorLight));
    barn.list();
    await until(() => rig.bridges.all()[1].inventory?.devices.length === 1);
    expect(looked).not.toHaveBeenCalled();
    expect(kinds()).toEqual(['snapshot']);
  });

  it('is followed to the installation it speaks in now', async () => {
    await connectBarn();
    rig.z2m.report('Saw plug', { power: 5 });
    await pause();
    const { observer, power, kinds } = watched();
    rig.provider.observe(PLUG, observer);
    await pause();
    barn.join(PLUG, fakeDevice(PLUG, 'Barn plug', EXPOSES.plug));
    await pause();
    barn.report('Barn plug', { power: 7 });
    await pause();
    expect(power()).toEqual([[7, true]]);
    expect(kinds()).toContain('device');
    // What the former one repeats of it is of no interest any more.
    barn.report('Barn plug', { power: 8 });
    await pause();
    expect(power()).toEqual([
      [7, true],
      [8, true],
    ]);
  });
});
