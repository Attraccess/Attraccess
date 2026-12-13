// What an action asks for, generated from the manifest: choices and numbers with the bounds and step of the device, shown
// in the unit the device page uses.
import type { DeviceArgument } from '@attraccess/plugins-backend-sdk';
import type { ArgumentAvailability, CommandArgument, CommandDefinition } from '../../shared/profiles';
import { describeArguments, toShown } from './describe-arguments';

const argument = (overrides: Partial<CommandArgument>): CommandArgument => ({
  name: 'value',
  type: 'integer',
  required: true,
  labelKey: 'test.label',
  ...overrides,
});

const offered = (overrides: Partial<ArgumentAvailability>): ArgumentAvailability => ({
  name: 'value',
  available: true,
  min: null,
  max: null,
  step: null,
  options: null,
  ...overrides,
});

const command = (overrides: Partial<CommandDefinition>): CommandDefinition =>
  ({
    id: 'move',
    name: 'Move',
    labelKey: 'test.label',
    cluster: 'colorControl',
    kind: 'invoke',
    commandId: 6,
    control: 'number',
    args: [],
    ...overrides,
  }) as CommandDefinition;

const base = { key: 'value', name: { en: 'test.label', de: 'test.label' }, required: true };
const described = (overrides: Partial<CommandArgument>, availability?: Partial<ArgumentAvailability>): DeviceArgument =>
  describeArguments(command({ args: [argument(overrides)] }), availability ? [offered(availability)] : [])[0];

const MODES: Partial<CommandArgument> = {
  type: 'enum',
  options: [
    { key: 'off', value: 0, labelKey: 'mode.off' },
    { key: 'low', value: 1, labelKey: 'mode.low' },
    { key: 'high', value: 3, labelKey: 'mode.high' },
  ],
};

describe('the arguments of an action', () => {
  it('ask for a yes or no with its default, if it has one', () => {
    expect(described({ type: 'boolean', default: true })).toEqual({ ...base, type: 'boolean', default: true });
    expect(described({ type: 'boolean', default: null, required: false })).toEqual({
      key: base.key,
      name: base.name,
      type: 'boolean',
    });
  });

  it('offer the modes the device offers, the first preselected', () => {
    expect(described(MODES, { options: [1, 3] })).toEqual({
      ...base,
      type: 'choice',
      options: [
        { value: 'low', name: { en: 'mode.low', de: 'mode.low' } },
        { value: 'high', name: { en: 'mode.high', de: 'mode.high' } },
      ],
      default: 'low',
    });
    expect(described(MODES)).toMatchObject({ options: { length: 3 }, default: 'off' });
    const none = described(MODES, { options: [] });
    expect(none).toMatchObject({ options: [] });
    expect(none).not.toHaveProperty('default');
  });

  it('give the number of a chosen mode back, and everything else as it is', () => {
    const { args } = { args: [argument({ ...MODES, name: 'mode' }), argument({ name: 'level' })] };
    expect(toShown(command({ args }), { mode: 'high', level: 40, color: '#ff0000' })).toEqual({
      mode: 3,
      level: 40,
      color: '#ff0000',
    });
  });

  it('align the lowest value of a slider with the step of the device, and start there', () => {
    const level = { control: 'slider', min: 0, max: 100, unit: '%' } as const;
    expect(described(level, { min: 5, max: 100, step: 10 })).toEqual({
      ...base,
      type: 'number',
      control: 'slider',
      unit: '%',
      min: 10,
      max: 100,
      step: 10,
      default: 10,
    });
    // Steps that miss the maximum would not let anybody choose it.
    expect(described(level, { min: 0, max: 100, step: 30 })).toMatchObject({ min: 0, max: 100, step: 1 });
  });

  it('take the default over the lowest value and leave out unknown bounds', () => {
    expect(described({ type: 'number', control: 'slider', default: 40 })).toEqual({
      ...base,
      type: 'number',
      control: 'slider',
      default: 40,
    });
    expect(described({ step: 1 })).toEqual({ ...base, type: 'number', step: 1 });
  });

  it('show converted bounds in the shown unit, in order, and drop a converted step', () => {
    const temperature = {
      control: 'colorTemperature',
      converter: 'miredKelvin',
      min: 153,
      max: 500,
      step: 1,
      unit: 'K',
    } as const;
    expect(described(temperature)).toEqual({
      ...base,
      type: 'number',
      control: 'colorTemperature',
      unit: 'K',
      min: 2000,
      max: 6536,
      step: 1,
      default: 2000,
    });
    // One bound converts to nothing (0 mireds): the other stays as it is.
    const open = described({ ...temperature, min: 0 });
    expect(open).toMatchObject({ max: 2000 });
    expect(open).not.toHaveProperty('min');
  });

  it('give a duration no start value', () => {
    expect(described({ type: 'duration', min: 1 })).toEqual({ ...base, type: 'duration', min: 1 });
  });

  it('are one picked colour for a colour command, and its other arguments', () => {
    const args = [
      argument({ name: 'hue' }),
      argument({ name: 'saturation' }),
      argument({ name: 'transitionTime', type: 'duration', required: false }),
    ];
    expect(describeArguments(command({ control: 'color', colorSpace: 'hs', args }), [])).toEqual([
      { key: 'color', name: base.name, type: 'color', required: true, default: '#ffffff' },
      { key: 'transitionTime', name: base.name, type: 'duration' },
    ]);
  });

  it('leave out what the device does not take', () => {
    const args = [argument({ name: 'level' }), argument({ name: 'rate', required: false })];
    const availability = [offered({ name: 'level', min: 0, max: 254 }), offered({ name: 'rate', available: false })];
    expect(describeArguments(command({ args }), availability)).toMatchObject([{ key: 'level', min: 0, max: 254 }]);
  });
});
