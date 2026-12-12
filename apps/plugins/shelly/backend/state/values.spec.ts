import { mergeStatus } from './merge-status';
import { partLabel, partsOf, readValue, type ValueKey } from './values';

const read = (generation: number, status: unknown, kind: string, id: number, key: ValueKey) =>
  readValue(generation, status, { kind, id }, key);
const offered = (generation: number, status: unknown) =>
  partsOf(generation, status).map(({ component, values }) => `${component.kind}:${component.id} ${values.join()}`);

describe('Gen2+ parts and values', () => {
  const plug = { 'switch:0': { id: 0, output: false, apower: 0, aenergy: { total: 1234.567 } }, sys: {}, wifi: null };

  it('reads an output, its power in W and its counter in kWh', () => {
    expect(offered(2, plug)).toEqual(['switch:0 output,power,energy']);
    // Off and 0 W are values like any other.
    expect(read(2, plug, 'switch', 0, 'output')).toEqual({ value: false, reason: null });
    expect(read(2, plug, 'switch', 0, 'power')).toEqual({ value: 0, reason: null });
    expect(read(2, plug, 'switch', 0, 'energy')).toEqual({ value: 1.234567, reason: null });
  });

  it('offers only what the part has', () => {
    expect(offered(2, { 'switch:0': { output: true }, 'input:0': { state: true } })).toEqual(['switch:0 output']);
    expect(offered(2, { 'cover:0': { output: 'open', apower: 1, aenergy: { total: 1 } } })).toEqual([
      'cover:0 power,energy',
    ]);
    expect(offered(3, { 'pm1:0': { apower: 1, aenergy: { total: 1 } }, 'rgbw:0': { output: true } })).toEqual([
      'rgbw:0 output',
      'pm1:0 power,energy',
    ]);
    expect(offered(2, null)).toEqual([]);
  });

  it('takes the counter of an energy meter from its data component', () => {
    const status = { 'em1:1': { act_power: -12.5 }, 'em1data:1': { total_act_energy: 2500 } };
    expect(offered(2, status)).toEqual(['em1:1 power,energy']);
    expect(read(2, status, 'em1', 1, 'power').value).toBe(-12.5);
    expect(read(2, status, 'em1', 1, 'energy').value).toBe(2.5);
  });

  it('offers a three-phase meter as a whole and by phase', () => {
    const status = {
      'em:0': { total_act_power: 60, a_act_power: 10, b_act_power: 20, c_act_power: 30 },
      'emdata:0': { total_act: 6000, a_total_act_energy: 1000, b_total_act_energy: 2000, c_total_act_energy: 3000 },
    };
    const kinds = ['em', 'em-a', 'em-b', 'em-c'];
    expect(partsOf(2, status).map(({ component }) => component.kind)).toEqual(kinds);
    expect(kinds.map((kind) => read(2, status, kind, 0, 'power').value)).toEqual([60, 10, 20, 30]);
    expect(kinds.map((kind) => read(2, status, kind, 0, 'energy').value)).toEqual([6, 1, 2, 3]);
    expect(partLabel({ kind: 'em-b', id: 0 }).de).toBe('Dreiphasenzähler 0, Phase B');
  });

  it.each([
    ['a missing part', {}, 'not_reported'],
    ['a part that is gone', { 'switch:0': null }, 'not_reported'],
    ['a missing field', { 'switch:0': {} }, 'not_reported'],
    ['null', { 'switch:0': { aenergy: { total: null } } }, 'null_from_device'],
    ['a null counter', { 'switch:0': { aenergy: null } }, 'null_from_device'],
    ['a text', { 'switch:0': { aenergy: { total: '12' } } }, 'malformed'],
    ['a number that is none', { 'switch:0': { aenergy: { total: NaN } } }, 'malformed'],
    ['a negative counter', { 'switch:0': { aenergy: { total: -1 } } }, 'out_of_range'],
  ])('gives no value for %s', (_name, status, reason) => {
    expect(read(2, status, 'switch', 0, 'energy')).toEqual({ value: null, reason });
  });

  it('never gives an output that is not on or off', () => {
    expect(read(2, { 'switch:0': { output: null } }, 'switch', 0, 'output').reason).toBe('null_from_device');
    expect(read(2, { 'switch:0': { output: 1 } }, 'switch', 0, 'output').reason).toBe('malformed');
  });

  it.each([0.0001, 0.001, 0.1 + 0.2, 1 / 3, 5907.467, 123456789.123])(
    'writes a counter of %d Wh without an exponent and with at most nine decimals',
    (total) => {
      const { value } = read(2, { 'switch:0': { aenergy: { total } } }, 'switch', 0, 'energy');
      expect(String(value)).toMatch(/^\d+(\.\d{1,9})?$/);
      expect(value).toBeCloseTo(total / 1000, 6);
    },
  );
});

describe('Gen1 parts and values', () => {
  const meter = (power: number, total: number, extra = {}) => ({ power, total, is_valid: true, ...extra });

  it('gives each relay its own meter and converts Watt-minutes', () => {
    const status = { relays: [{ ison: true }, { ison: false }], meters: [meter(60, 60_000), meter(0, 1)] };
    expect(offered(1, status)).toEqual(['switch:0 output,power,energy', 'switch:1 output,power,energy']);
    expect(read(1, status, 'switch', 0, 'energy').value).toBe(1);
    expect(read(1, status, 'switch', 1, 'energy').value).toBe(0.000017);
    expect(read(1, status, 'switch', 1, 'output').value).toBe(false);
  });

  it('does the same for lights', () => {
    const status = { lights: [{ ison: true }], meters: [meter(5, 30_000)] };
    expect(offered(1, status)).toEqual(['light:0 output,power,energy']);
    expect(read(1, status, 'light', 0, 'energy').value).toBe(0.5);
  });

  it('makes a meter that two relays or a roller share a part of its own', () => {
    expect(offered(1, { relays: [{ ison: true }, { ison: false }], meters: [meter(1, 1)] })).toEqual([
      'switch:0 output',
      'switch:1 output',
      'meter:0 power,energy',
    ]);
    expect(offered(1, { rollers: [{}], meters: [meter(1, 1)] })).toEqual(['meter:0 power,energy']);
  });

  it('reads energy meters in Wh', () => {
    const status = { relays: [{ ison: true }], emeters: [meter(100, 1500), meter(0, 0)] };
    expect(offered(1, status)).toEqual(['switch:0 output', 'emeter:0 power,energy', 'emeter:1 power,energy']);
    expect(read(1, status, 'emeter', 0, 'energy').value).toBe(1.5);
  });

  it('gives no value for a reading the meter calls invalid, but still the output', () => {
    const status = { relays: [{ ison: true }], meters: [meter(0, 0, { is_valid: false })] };
    expect(read(1, status, 'switch', 0, 'power')).toEqual({ value: null, reason: 'invalid_reading' });
    expect(read(1, status, 'switch', 0, 'energy')).toEqual({ value: null, reason: 'invalid_reading' });
    expect(read(1, status, 'switch', 0, 'output')).toEqual({ value: true, reason: null });
  });
});

describe('partial status', () => {
  it('keeps what a notification leaves out and takes null as gone', () => {
    const known = { 'switch:0': { output: true, apower: 5, aenergy: { total: 10, minute_ts: 1 } }, sys: { uptime: 1 } };
    const merged = mergeStatus(known, { ts: 2, 'switch:0': { id: 0, apower: null, aenergy: { total: 11 } } });
    expect(merged).toEqual({
      ts: 2,
      'switch:0': { id: 0, output: true, apower: null, aenergy: { total: 11, minute_ts: 1 } },
      sys: { uptime: 1 },
    });
    expect(known['switch:0'].apower).toBe(5);
    expect(read(2, mergeStatus(known, { 'switch:0': null }), 'switch', 0, 'output').reason).toBe('not_reported');
  });

  it('takes a status of any depth', () => {
    const deep = () => JSON.parse('{"a":'.repeat(50_000) + '1' + '}'.repeat(50_000));
    expect(() => mergeStatus(deep(), deep())).not.toThrow();
  });
});
