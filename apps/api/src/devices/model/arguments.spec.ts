import type { DeviceAction, DeviceArgument } from '@attraccess/plugins-backend-sdk';
import { argumentValue, argumentValues, configuredArguments, InvalidArgumentError } from './arguments';

type Shape = DeviceArgument extends infer Each ? (Each extends unknown ? Omit<Each, 'key' | 'name'> : never) : never;
const argument = (shape: Shape) => ({ key: 'x', name: { en: 'X', de: 'X' }, ...shape }) as DeviceArgument;

describe('a value for an argument', () => {
  const percent = argument({ type: 'number', min: 0, max: 100, step: 1 });
  const speed = argument({ type: 'choice', options: [{ value: 'fast', name: { en: 'Fast', de: 'Schnell' } }] });

  it.each([
    ['a number', percent, 33.3, 33],
    ['the last step in the range', argument({ type: 'number', min: 10, max: 48, step: 5 }), 48, 45],
    ['a computed number just past the end', percent, 100.2, 100],
    ['a range smaller than its step', argument({ type: 'number', min: 1, max: 2, step: 5 }), 2, 1],
    ['a number as text', percent, ' 12 ', 12],
    ['a number without steps', argument({ type: 'number' }), '0.25', 0.25],
    ['whole seconds', argument({ type: 'duration' }), '1.6', 2],
    ['yes', argument({ type: 'boolean' }), ' On ', true],
    ['no', argument({ type: 'boolean' }), 0, false],
    ['a choice', speed, ' fast ', 'fast'],
    ['a colour', argument({ type: 'color' }), '#FF8800', '#ff8800'],
    ['a text', argument({ type: 'text' }), 5, '5'],
    ['an object as text', argument({ type: 'text' }), { a: 1 }, '{"a":1}'],
  ])('is taken: %s', (_, given, value, expected) => {
    expect(argumentValue(given, value)).toBe(expected);
  });

  it.each([
    ['no number', percent, 'much', 'must be a number, not "much"'],
    ['nothing', percent, ' ', 'must be a number'],
    ['out of range', percent, 101, 'must be from 0 to 100, not 101'],
    ['out of range, by the given number', argument({ type: 'number', min: 10, max: 48, step: 5 }), 99, 'not 99'],
    ['too much', argument({ type: 'number', max: 5 }), 6, 'must be at most 5'],
    ['too little', argument({ type: 'number', min: 5 }), 4, 'must be at least 5'],
    ['a negative duration', argument({ type: 'duration' }), -3, 'must be at least 0'],
    ['neither yes nor no', argument({ type: 'boolean' }), 'maybe', 'must be true or false'],
    ['an unknown choice', speed, 'slow', 'has no choice "slow"'],
    ['no colour', argument({ type: 'color' }), 'red', 'must be a colour'],
  ])('is refused: %s', (_, given, value, message) => {
    expect(() => argumentValue(given, value)).toThrow(InvalidArgumentError);
    expect(() => argumentValue(given, value)).toThrow(message);
  });

  it('is refused in both languages', () => {
    const level = argument({ type: 'number', min: 0, max: 5 });
    const named = { ...level, name: { en: 'Level', de: 'Stufe' } } as DeviceArgument;
    expect(() => argumentValue(named, 9)).toThrow(
      expect.objectContaining({
        text: { en: '"Level" must be from 0 to 5, not 9.', de: '"Stufe" muss von 0 bis 5 sein, nicht 9.' },
      }),
    );
  });
});

describe('the arguments of an action', () => {
  const name = { en: 'X', de: 'X' };
  const action: DeviceAction = {
    key: 'go',
    name,
    timeoutSeconds: 1,
    confirms: true,
    arguments: [
      { key: 'level', name, type: 'number', required: true, default: 7 },
      { key: 'note', name, type: 'text' },
      { key: 'speed', name: { en: 'Speed', de: 'Tempo' }, type: 'number', required: true },
    ],
  };

  it('take their preset when they are needed, and stay out when they are not', () => {
    expect(argumentValues(action, { level: '', speed: 2 })).toEqual({ level: 7, speed: 2 });
    expect(() => argumentValues(action, {})).toThrow('"Speed" is missing.');
  });

  it('are the settings of the node with their templates filled in', () => {
    const config = { arg_level: '{{input.a}}', arg_note: 'hi', action: 'go' };
    expect(configuredArguments(config, (template) => `<${template}>`)).toEqual({ level: '<{{input.a}}>', note: 'hi' });
  });
});
