import { EXPOSES, fakeDevice } from '../testing/devices.fixture';
import { COORDINATOR } from '../testing/fake-z2m.test-utils';
import { pause, Zigbee2MqttRig } from '../testing/rig.test-utils';
import { readDevices } from '../z2m/messages';
import { abilitiesOf, isUsable } from './models';

const PLUG = '0x00158d0001111111';
const ODD = '0x00158d0002222222';
const read = (exposes: readonly Record<string, unknown>[]) => {
  const [device] = readDevices([fakeDevice(PLUG, 'x', exposes)]) ?? [];
  return device;
};

describe('devices nobody can read', () => {
  const nested = () => {
    let expose: Record<string, unknown> = { type: 'numeric', name: 'level', property: 'level', access: 1 };
    for (let depth = 0; depth < 40; depth += 1) {
      expose = { type: 'composite', name: 'group', property: 'group', access: 7, features: [expose] };
    }
    return expose;
  };

  it('are listed as unsupported, and take no other one with them', async () => {
    const rig = new Zigbee2MqttRig();
    rig.z2m.devices = [fakeDevice(PLUG, 'Saw plug', EXPOSES.plug), fakeDevice(ODD, 'Odd', EXPOSES.plug)];
    rig.z2m.groups = [
      { id: 1, friendly_name: 'Both', members: [PLUG, ODD].map((ieee_address) => ({ ieee_address, endpoint: 1 })) },
    ];
    await rig.start();
    // As if a shape came along that the mapping does not expect.
    const [, odd] = rig.connection.inventory?.devices ?? [];
    const broken = {
      ...odd,
      definition: {
        model: 'M1',
        vendor: 'Acme',
        description: '',
        supportsOta: false,
        get exposes(): never {
          throw new Error('unreadable');
        },
      },
    };
    const { inventory } = rig.connection;
    rig.connection.inventory = inventory && { ...inventory, devices: [inventory.devices[0], broken] };
    const list = await rig.provider.list();
    expect(list.map(({ name, parts }) => [name, parts[0]?.actions.map(({ key }) => key)])).toEqual([
      ['Saw plug', ['on', 'off', 'toggle', 'send_message']],
      ['Odd', undefined],
      ['Both', ['send_message']],
    ]);
    expect(list[1].attention?.map(({ key }) => key)).toEqual(['unsupported']);
    const device = jest.fn();
    const snapshot = jest.fn();
    const none = () => undefined;
    rig.provider.observe(ODD, {
      ...{ snapshot, device, settled: none, readings: none, health: none, event: none, interrupted: none },
    });
    await pause();
    expect(snapshot).toHaveBeenCalledTimes(1);
    await expect(rig.provider.describe(`group-${COORDINATOR}-1`)).resolves.toBeTruthy();
    await rig.stop();
  });

  it('do not get further than the list: what is nested too deep or too long is left out', () => {
    expect(read([nested(), ...EXPOSES.plug]).definition?.exposes).toHaveLength(EXPOSES.plug.length);
    const many = Array.from({ length: 5_000 }, (_, index) => ({ type: 'text', name: `n${index}`, access: 1 }));
    expect(read(many).definition?.exposes).toHaveLength(500);
  });
});

describe('what a person recognizes a device by', () => {
  const names = (exposes: readonly Record<string, unknown>[]) => abilitiesOf(read(exposes)).map(({ en }) => en);

  it('is what it does first, then what it measures, without its own condition', () => {
    expect(names(EXPOSES.plug)).toEqual(['Turn on', 'Turn off', 'Toggle', 'State', 'Power', 'Current']);
    expect(names(EXPOSES.doubleSwitch)).toEqual(['Turn on', 'Turn off', 'Toggle', 'State']);
    expect(names(EXPOSES.button)).toEqual(['Button or gesture', 'Battery']);
    const cover = names(EXPOSES['S4SW-002P16EU-COVER']);
    expect(cover.slice(0, 5)).toEqual(['Open', 'Close', 'Stop', 'Move to position', 'Tilt']);
    expect(cover).toHaveLength(6);
    expect(cover).not.toContain('IP address');
  });

  it('is nothing for a model Zigbee2MQTT does not know', () => {
    const device = { ...read([]), definition: null };
    expect(abilitiesOf(device)).toEqual([]);
    expect(isUsable(device)).toBe(false);
  });
});
