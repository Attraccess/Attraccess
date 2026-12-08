// The flow node's argument fields, generated from the manifest: a boolean, a choice of the modes every endpoint offers,
// and numbers with the shown bounds and step of the device, converted like the device page shows them.
import type { ArgumentAvailability } from './capability-state';
import { argumentProperty, commandProperties, intersectAvailability, shownArguments } from './flow-schema';
import type { CommandArgument, CommandDefinition } from './types';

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

const title = { title: 'test.label', translations: { de: { title: 'test.label' } } };

describe('argumentProperty', () => {
  it('draws a boolean with its default', () => {
    expect(argumentProperty(argument({ type: 'boolean', default: true }), null)).toEqual({
      ...title,
      type: 'boolean',
      default: true,
    });
    expect(argumentProperty(argument({ type: 'boolean', default: null }), null)).toEqual({ ...title, type: 'boolean' });
  });

  it('offers the modes the device offers, the first preselected', () => {
    const modes = argument({
      type: 'enum',
      options: [
        { key: 'off', value: 0, labelKey: 'mode.off' },
        { key: 'low', value: 1, labelKey: 'mode.low' },
        { key: 'high', value: 3, labelKey: 'mode.high' },
      ],
    });
    expect(argumentProperty(modes, offered({ options: [1, 3] }))).toMatchObject({
      type: 'integer',
      controlKind: 'modeSelect',
      oneOf: [expect.objectContaining({ const: 1 }), expect.objectContaining({ const: 3 })],
      default: 1,
    });
    expect(argumentProperty(modes, null)).toMatchObject({ default: 0 });
    expect(argumentProperty(modes, null).oneOf).toHaveLength(3);
    const none = argumentProperty(modes, offered({ options: [] }));
    expect(none.oneOf).toEqual([]);
    expect(none).not.toHaveProperty('default');
  });

  it('aligns the lowest value of a slider with the device step and starts there', () => {
    const level = argument({ name: 'level', control: 'slider', min: 0, max: 100, unit: '%' });
    expect(argumentProperty(level, offered({ min: 5, max: 100, step: 10 }))).toEqual({
      ...title,
      unit: '%',
      type: 'integer',
      controlKind: 'slider',
      minimum: 10,
      maximum: 100,
      multipleOf: 10,
      default: 10,
    });
  });

  it('takes the default over the lowest value and leaves out unknown bounds', () => {
    expect(argumentProperty(argument({ type: 'number', control: 'slider', default: 40 }), null)).toEqual({
      ...title,
      type: 'number',
      controlKind: 'slider',
      default: 40,
    });
    expect(argumentProperty(argument({ step: 1 }), null)).toEqual({ ...title, type: 'integer', multipleOf: 1 });
  });

  it('shows converted bounds in the shown unit, in order, and drops a converted step', () => {
    const temperature = argument({
      name: 'colorTemperatureMireds',
      control: 'colorTemperature',
      converter: 'miredKelvin',
      min: 153,
      max: 500,
      step: 1,
      unit: 'K',
    });
    expect(argumentProperty(temperature, null)).toEqual({
      ...title,
      unit: 'K',
      type: 'integer',
      controlKind: 'colorTemperature',
      minimum: 2000,
      maximum: 6536,
      default: 2000,
    });
    // One bound converts to nothing (0 mireds): the other stays as it is.
    const open = argumentProperty({ ...temperature, min: 0 }, null);
    expect(open).toMatchObject({ maximum: 2000 });
    expect(open).not.toHaveProperty('minimum');
  });

  it('gives a duration no start value', () => {
    expect(argumentProperty(argument({ type: 'duration', min: 1 }), null)).toEqual({
      ...title,
      type: 'integer',
      controlKind: 'duration',
      minimum: 1,
    });
  });
});

describe('intersectAvailability', () => {
  it('is nothing for no endpoints', () => {
    expect(intersectAvailability([])).toBeNull();
  });

  it('keeps the tightest bounds and the shared choices', () => {
    expect(
      intersectAvailability([
        offered({ min: 0, max: 100, step: 1, options: [0, 1, 2, 3] }),
        offered({ min: 10, max: 90, step: 5, options: [1, 3] }),
        offered({ available: false }),
      ]),
    ).toEqual({ name: 'value', available: false, min: 10, max: 90, step: 5, options: [1, 3] });
    expect(intersectAvailability([offered({})])).toMatchObject({ min: null, max: null, step: null, options: null });
  });
});

describe('commandProperties', () => {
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

  it('turns a colour command’s colour arguments into one picked colour, the others into their own fields', () => {
    const { properties, required } = commandProperties(
      command({
        control: 'color',
        colorSpace: 'hs',
        args: [
          argument({ name: 'hue' }),
          argument({ name: 'saturation' }),
          argument({ name: 'transitionTime', type: 'duration', required: false }),
        ],
      }),
    );
    expect(Object.keys(properties)).toEqual(['arg_color', 'arg_transitionTime']);
    expect(properties.arg_color).toMatchObject({ type: 'string', controlKind: 'color', default: '#ffffff' });
    expect(required).toEqual(['arg_color']);
  });

  it('leaves out an argument some endpoint does not offer', () => {
    const { properties, required } = commandProperties(
      command({ args: [argument({ name: 'level' }), argument({ name: 'rate', required: false })] }),
      new Map([
        ['level', offered({ name: 'level', min: 0, max: 254 })],
        ['rate', offered({ name: 'rate', available: false })],
      ]),
    );
    expect(Object.keys(properties)).toEqual(['arg_level']);
    expect(properties.arg_level).toMatchObject({ minimum: 0, maximum: 254 });
    expect(required).toEqual(['arg_level']);
  });

  it('reads the shown arguments back from a config', () => {
    expect(shownArguments({ device: '5', arg_level: 40, arg_color: '#ff0000' })).toEqual({
      level: 40,
      color: '#ff0000',
    });
  });
});
