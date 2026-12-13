import { CustomDeviceStateSchema, type CustomDeviceStateDefinition } from '@attraccess/application-models';
import { readingOf } from './state-value';
import { pathSteps, valueAt } from './value-path';

const state = (settings: Partial<CustomDeviceStateDefinition>) =>
  CustomDeviceStateSchema.parse({
    key: 'x',
    name: 'X',
    type: 'text',
    source: { kind: 'mqtt', connectionId: 'm', topic: 't' },
    ...settings,
  });
const read = (settings: Partial<CustomDeviceStateDefinition>, text: string) => {
  const { value, reason } = readingOf(state(settings), text, { observedAt: null });
  return reason ?? value;
};

describe('paths', () => {
  it.each([
    ['', []],
    ['a', ['a']],
    ['ENERGY.Power', ['ENERGY', 'Power']],
    ['a[0].b', ['a', 0, 'b']],
    ['[1][2]', [1, 2]],
    ['a["b.c"].d', ['a', 'b.c', 'd']],
    ["['x y']", ['x y']],
    ['a-b.c_d', ['a-b', 'c_d']],
    ['a..b', null],
    ['a.', null],
    ['a[x]', null],
    ['a[0]b', null],
    ['a.[0]', null],
  ])('%s', (path, steps) => expect(pathSteps(path)).toEqual(steps));

  it('finds a value only where one stands', () => {
    const text = '{"ENERGY":{"Power":5,"None":null},"list":[{"b":"x"}]}';
    expect(valueAt(text, 'ENERGY.Power')).toEqual({ value: 5 });
    expect(valueAt(text, 'list[0].b')).toEqual({ value: 'x' });
    expect(valueAt(text, 'list.0.b')).toEqual({ value: 'x' });
    for (const path of ['ENERGY.None', 'ENERGY.Voltage', 'list[1].b', 'ENERGY.Power.x', 'ENERGY.toString', 'a..b']) {
      expect(valueAt(text, path)).toEqual({ reason: 'value_missing' });
    }
    expect(valueAt('plain', 'a')).toEqual({ reason: 'not_json' });
    expect(valueAt('plain', null)).toEqual({ value: 'plain' });
  });
});

describe('values', () => {
  it.each([
    ['12.5', 12.5],
    [' 7 ', 7],
    ['-1e3', -1000],
    ['0', 0],
    ['', 'value_invalid'],
    ['12,5', 'value_invalid'],
    ['0x10', 'value_invalid'],
    ['nan', 'value_invalid'],
    ['true', 'value_invalid'],
  ])('number %j: %s', (text, value) => expect(read({ type: 'number' }, text)).toBe(value));

  it('multiplies numbers by the factor', () => {
    expect(read({ type: 'number', factor: 0.001 }, '1234')).toBe(1.234);
    expect(read({ type: 'number', factor: 0.1 }, '3')).toBe(0.3);
    expect(read({ type: 'number', path: 'w' }, '{"w":true}')).toBe('value_invalid');
  });

  it.each([
    ['ON', true],
    ['off', false],
    ['1', true],
    ['0', false],
    ['True', true],
    ['', 'value_invalid'],
    ['unavailable', 'value_invalid'],
  ])('on/off %j: %s', (text, value) => expect(read({ type: 'boolean' }, text)).toBe(value));

  it('takes only the given texts as on and off', () => {
    const open = { type: 'boolean' as const, onValue: 'OPEN', offValue: 'CLOSED' };
    expect(read(open, 'OPEN')).toBe(true);
    expect(read(open, 'CLOSED')).toBe(false);
    expect(read(open, 'open')).toBe('value_invalid');
    expect(read(open, 'ON')).toBe('value_invalid');
    expect(read({ type: 'boolean', path: 'a' }, '{"a":false}')).toBe(false);
  });

  it('knows only its choices', () => {
    const options = [{ value: 'eco', name: 'Eco', match: '1' }];
    expect(read({ type: 'enum', options, path: 'mode' }, '{"mode":1}')).toBe('eco');
    expect(read({ type: 'enum', options }, '2')).toBe('value_invalid');
  });

  it('takes a point in time as text or as seconds or milliseconds since 1970', () => {
    const at = '2026-01-02T03:04:05.000Z';
    expect(read({ type: 'datetime' }, '2026-01-02T03:04:05Z')).toBe(at);
    expect(read({ type: 'datetime' }, String(Date.parse(at) / 1000))).toBe(at);
    expect(read({ type: 'datetime' }, String(Date.parse(at)))).toBe(at);
    expect(read({ type: 'datetime' }, 'yesterday')).toBe('value_invalid');
    expect(read({ type: 'datetime' }, '9999999999999999999')).toBe('value_invalid');
  });

  it('keeps a text as it is and shows anything else as JSON', () => {
    expect(read({}, ' a b ')).toBe(' a b ');
    expect(read({ path: 'a' }, '{"a":{"b":1}}')).toBe('{"b":1}');
  });

  it('keeps the value before as the last known one', () => {
    const before = readingOf(state({ type: 'number', unit: 'W' }), '5', { observedAt: '2026-01-01T00:00:00Z' });
    expect(before).toMatchObject({ available: true, value: 5, unit: 'W' });
    expect(readingOf(state({ type: 'number', unit: 'W' }), 'x', { observedAt: null }, before)).toMatchObject({
      available: false,
      value: null,
      reason: 'value_invalid',
      unit: 'W',
      lastKnown: { value: 5, observedAt: '2026-01-01T00:00:00Z' },
    });
  });

  it.each(['text', 'boolean', 'enum', 'number', 'datetime'] as const)(
    'says that a value that nests thousands of levels deep is invalid: %s',
    (type) => {
      const deep = `{"a":${'['.repeat(20_000)}${']'.repeat(20_000)},"b":"1"}`;
      const options = [{ value: 'one', name: 'One', match: '1' }];
      expect(read({ type, path: 'a', ...(type === 'enum' ? { options } : {}) }, deep)).toBe('value_invalid');
      expect(read({ path: 'b' }, deep)).toBe('1');
    },
  );
});
