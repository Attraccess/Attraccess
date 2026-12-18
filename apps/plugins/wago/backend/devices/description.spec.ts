import type { WagoConfigurationSnapshot } from '../configuration/model';
import type { WagoConfigurationRevisionRow } from '../storage';
import { controllerName, partsOf } from './description';

type Channel = WagoConfigurationSnapshot['logicalChannels'][number];

const revision = (channels: Partial<Channel>[], snapshot: object = {}, presetProvenance: string | null = null) =>
  ({
    snapshot: JSON.stringify({ version: 1, physicalPoints: [], logicalChannels: channels, ...snapshot }),
    presetProvenance,
  }) as WagoConfigurationRevisionRow;

const part = (channel: Partial<Channel>, ...rest: [object?, (string | null)?]) =>
  partsOf(revision([{ id: 'io', ...channel }], ...rest))[0];

describe('a controller described as a device', () => {
  it('has no parts before a configuration is applied', () => {
    expect(partsOf(null)).toEqual([]);
  });

  it('offers a switched output to be turned on and off, with the value as an argument', () => {
    const { states, actions, events } = part({ capabilities: ['output'] });
    expect(states).toMatchObject([{ key: 'output', type: 'boolean' }]);
    expect(actions).toMatchObject([
      { key: 'set', arguments: [{ key: 'value', type: 'boolean', required: true }], confirms: true },
    ]);
    expect(events).toMatchObject([{ key: 'fault' }]);
  });

  it('offers a pulsed output only its pulse, with the configured time in its name', () => {
    const { actions } = part({ capabilities: ['output', 'pulse'], pulse: { durationMs: 500 } });
    expect(actions).toMatchObject([
      { key: 'pulse', name: { en: 'Trigger pulse (500 ms)', de: 'Impuls auslösen (500 ms)' } },
    ]);
  });

  it.each([
    { name: 'an input', channel: { capabilities: ['input' as const] } },
    { name: 'a disabled output', channel: { capabilities: ['output' as const], enabled: false as const } },
    {
      name: 'an output with unusable pulse settings',
      channel: { capabilities: ['output' as const, 'pulse' as const], pulse: { durationMs: 0 } },
    },
  ])('offers no action for $name', ({ channel }) => {
    expect(part(channel).actions).toEqual([]);
  });

  it('describes a measurement in its unit, with its range and whether it only counts up', () => {
    const measurement = (kind: 'live' | 'cumulative', unit: string) =>
      part({
        capabilities: ['input', 'measurement'],
        measurement: { unit, kind, scale: 1, offset: 0 } as Channel['measurement'],
        ...(kind === 'live' ? { range: { minimum: 0, maximum: 3_000 } as Channel['range'] } : {}),
      }).states;
    expect(measurement('live', 'watt')).toEqual([
      expect.objectContaining({ key: 'measurement', type: 'number', unit: 'W', min: 0, max: 3_000 }),
    ]);
    expect(measurement('cumulative', 'watt-hour')).toEqual([
      expect.objectContaining({ key: 'measurement', unit: 'Wh', cumulative: true }),
    ]);
    expect(part({ capabilities: ['input'] }).states).toMatchObject([{ key: 'input', type: 'boolean' }]);
  });

  describe('part names', () => {
    const names = (values: unknown) => JSON.stringify({ editor: { names: values } });
    const meter = {
      physicalPoints: [{ id: 'p', hardwareProfile: 'modbus', modbus: { deviceId: 'meter' } }],
      modbus: { devices: [{ id: 'meter', name: 'WAGO 879-3000' }] },
    };
    const measured = { capabilities: ['measurement' as const], physicalPointId: 'p' };

    it('take the name from the editor, with the meter it belongs to', () => {
      expect(part(measured, meter, names({ io: 'Active power' })).name.en).toBe('Active power · WAGO 879-3000');
      expect(part(measured, meter, names({ io: 'WAGO 879-3000 power' })).name.en).toBe('WAGO 879-3000 power');
    });

    it('name the terminal of an onboard channel', () => {
      const onboard = { physicalPoints: [{ id: 'p', hardwareProfile: '751-9301', channel: 0 }] };
      expect(part({ capabilities: ['output'], physicalPointId: 'p' }, onboard).name.en).toMatch(/^io · \S+/);
    });

    it.each([
      [undefined, 'io · DO1'],
      ['751-9301', 'io · DO1'],
      ['751-9402', 'io · DIO1'],
    ])('name the terminal as printed on a %s', (model, name) => {
      const onboard = { physicalPoints: [{ id: 'p', hardwareProfile: '751-9301', channel: 0 }] };
      const [channel] = partsOf(
        revision([{ id: 'io', capabilities: ['output'], physicalPointId: 'p' }], onboard),
        model,
      );
      expect(channel.name.en).toBe(name);
    });

    it.each([null, '{', JSON.stringify({ editor: { names: ['x'] } }), JSON.stringify({})])(
      'fall back to the ID without usable names: %j',
      (provenance) => {
        expect(part({ capabilities: ['input'] }, {}, provenance).name).toEqual({ en: 'io', de: 'io' });
      },
    );

    it('say that a channel is disabled', () => {
      expect(part({ capabilities: ['input'], enabled: false }).name).toEqual({
        en: 'io (disabled)',
        de: 'io (deaktiviert)',
      });
    });
  });

  it('is named like the controller, or after its hardware', () => {
    expect(controllerName({ name: 'Workshop', hardwareId: 'cc100' })).toBe('Workshop');
    expect(controllerName({ name: null, hardwareId: 'cc100' })).toBe('cc100');
  });
});
