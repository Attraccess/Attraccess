import { parseComponents, type StateKey } from './component';
import { mergeStatus } from './merge-status';
import { componentsOf, readComponents } from './read-components';

const gen1 = (status: unknown, model: string | null = null) => readComponents({ generation: 1, model }, status);
const gen2 = (status: unknown) => readComponents({ generation: 2, model: null }, status);
type Readings = ReturnType<typeof gen2>;

/** `kind:id states | actions | events` of each component. */
const offered = (readings: Readings) =>
  componentsOf(readings).map(
    ({ kind, id, states, actions, events }) => `${kind}:${id} ${states.join()} | ${actions.join()} | ${events.join()}`,
  );
const value = (readings: Readings, key: string, state: StateKey) =>
  readings.find(({ kind, id }) => `${kind}:${id}` === key)?.values[state];
const known = (expected: unknown) => ({ value: expected, reason: null });

describe('Gen2 and later', () => {
  it('reads a plug: 0 W and off are values like any other', () => {
    const plug = gen2({
      'switch:0': {
        output: false,
        apower: 0,
        voltage: 231.5,
        current: 0.02,
        aenergy: { total: 1234.567 },
        temperature: { tC: 41.2, tF: 106.2 },
      },
      sys: {},
      wifi: null,
    });
    expect(offered(plug)).toEqual(['switch:0 on,power,energy,voltage,current,temperature | on,off,toggle | ']);
    expect(value(plug, 'switch:0', 'on')).toEqual(known(false));
    expect(value(plug, 'switch:0', 'power')).toEqual(known(0));
    expect(value(plug, 'switch:0', 'energy')).toEqual(known(1.234567));
    expect(value(plug, 'switch:0', 'voltage')).toEqual(known(231.5));
    expect(value(plug, 'switch:0', 'current')).toEqual(known(0.02));
    expect(value(plug, 'switch:0', 'temperature')).toEqual(known(41.2));
  });

  it('offers only what the device reports', () => {
    expect(offered(gen2({ 'switch:0': { output: true }, 'light:0': { output: true }, 'ble:0': {} }))).toEqual([
      'switch:0 on | on,off,toggle | ',
      'light:0 on | on,off,toggle | ',
    ]);
    expect(offered(gen2({ 'rgbw:1': { output: true, brightness: 30 }, 'temperature:100': { tC: 21 } }))).toEqual([
      'rgbw:1 on,brightness | on,off,toggle,brightness | ',
      'temperature:100 temperature |  | ',
    ]);
    expect(offered(gen2(null))).toEqual([]);
  });

  it('knows the position only of a calibrated cover', () => {
    const calibrated = gen2({ 'cover:0': { state: 'stopped', pos_control: true, current_pos: 40, apower: 0 } });
    expect(offered(calibrated)).toEqual(['cover:0 state,position,power | open,close,stop,position | ']);
    expect(value(calibrated, 'cover:0', 'position')).toEqual(known(40));
    const other = gen2({ 'cover:0': { state: 'sideways', pos_control: false, current_pos: null } });
    expect(offered(other)).toEqual(['cover:0 state | open,close,stop | ']);
    expect(value(other, 'cover:0', 'state')?.reason).toBe('malformed');
  });

  it('tells a button, which has no state, from a switch input', () => {
    const status = { 'input:0': { state: true }, 'input:1': { state: null }, 'input:2': { percent: 3 } };
    expect(offered(gen2(status))).toEqual(['input:0 on |  | ', 'input:1  |  | short,double,triple,long']);
  });

  it('takes the counter of an energy meter from its data component', () => {
    const meter = gen2({
      'em1:1': { act_power: -12.5, voltage: 230, current: 0.1 },
      'em1data:1': { total_act_energy: 2500 },
    });
    expect(offered(meter)).toEqual(['em1:1 power,energy,voltage,current |  | ']);
    expect(value(meter, 'em1:1', 'power')).toEqual(known(-12.5));
    expect(value(meter, 'em1:1', 'energy')).toEqual(known(2.5));
  });

  it('offers a three-phase meter as a whole and by phase', () => {
    const meter = gen2({
      'em:0': {
        total_act_power: 60,
        total_current: 1,
        a_act_power: 10,
        b_act_power: 20,
        c_act_power: 30,
        a_voltage: 229,
      },
      'emdata:0': { total_act: 6000, a_total_act_energy: 1000, b_total_act_energy: 2000, c_total_act_energy: 3000 },
    });
    expect(offered(meter)).toEqual([
      'em:0 power,energy,current |  | ',
      'em-a:0 power,energy,voltage |  | ',
      'em-b:0 power,energy |  | ',
      'em-c:0 power,energy |  | ',
    ]);
    expect(value(meter, 'em-b:0', 'energy')).toEqual(known(2));
  });

  it.each([
    ['null', { aenergy: { total: null } }, 'null_from_device'],
    ['a null counter', { aenergy: null }, 'null_from_device'],
    ['a text', { aenergy: { total: '12' } }, 'malformed'],
    ['a number that is none', { aenergy: { total: NaN } }, 'malformed'],
    ['a negative counter', { aenergy: { total: -1 } }, 'out_of_range'],
  ])('gives no value for %s', (_name, fields, reason) => {
    expect(value(gen2({ 'switch:0': fields }), 'switch:0', 'energy')).toEqual({ value: null, reason });
  });

  it('never makes something off that is not on or off', () => {
    expect(value(gen2({ 'switch:0': { output: null } }), 'switch:0', 'on')?.reason).toBe('null_from_device');
    expect(value(gen2({ 'switch:0': { output: 1 } }), 'switch:0', 'on')?.reason).toBe('malformed');
    expect(value(gen2({ 'light:0': { brightness: 120 } }), 'light:0', 'brightness')?.reason).toBe('out_of_range');
    expect(value(gen2({ 'light:0': { brightness: '1' } }), 'light:0', 'brightness')?.reason).toBe('malformed');
  });

  it.each([0.0001, 0.001, 0.1 + 0.2, 1 / 3, 5907.467, 123456789.123])(
    'writes a counter of %d Wh without an exponent and with at most nine decimals',
    (total) => {
      const read = value(gen2({ 'switch:0': { aenergy: { total } } }), 'switch:0', 'energy')?.value;
      expect(String(read)).toMatch(/^\d+(\.\d{1,9})?$/);
      expect(read).toBeCloseTo(total / 1000, 6);
    },
  );
});

describe('Gen1', () => {
  const meter = (power: number, total: number, extra = {}) => ({ power, total, is_valid: true, ...extra });

  it('gives each relay its own meter, and the device a part for itself', () => {
    const relays = gen1({
      relays: [{ ison: true }, { ison: false }],
      meters: [meter(60, 60_000), meter(0, 1)],
      tmp: { tC: 40, tF: 104, is_valid: true },
      voltage: 228.4,
    });
    expect(offered(relays)).toEqual([
      'switch:0 on,power,energy | on,off,toggle | ',
      'switch:1 on,power,energy | on,off,toggle | ',
      'device:0 voltage,temperature |  | ',
    ]);
    expect(value(relays, 'switch:0', 'energy')).toEqual(known(1));
    expect(value(relays, 'switch:1', 'energy')).toEqual(known(0.000017));
    expect(value(relays, 'switch:1', 'on')).toEqual(known(false));
    expect(value(relays, 'device:0', 'temperature')).toEqual(known(40));
  });

  it('offers a brightness for white light only', () => {
    const white = gen1({ lights: [{ ison: true, mode: 'white', brightness: 55 }], meters: [meter(5, 30_000)] });
    expect(offered(white)).toEqual(['light:0 on,brightness,power,energy | on,off,toggle,brightness | ']);
    expect(value(white, 'light:0', 'brightness')).toEqual(known(55));
    expect(offered(gen1({ lights: [{ ison: true, mode: 'color', brightness: 55, gain: 3 }] }))).toEqual([
      'light:0 on | on,off,toggle | ',
    ]);
  });

  it.each([
    [{ state: 'open' }, 'opening'],
    [{ state: 'close' }, 'closing'],
    [{ state: 'stop' }, 'stopped'],
    [{ state: 'stop', positioning: true, current_pos: 100 }, 'open'],
    [{ state: 'stop', positioning: true, current_pos: 0 }, 'closed'],
    [{ state: 'stop', positioning: true, current_pos: 40 }, 'stopped'],
    [{ state: 'stop', calibrating: true }, 'calibrating'],
    [{ state: 'sideways' }, null],
  ])('says of the roller %j that it is %s', (roller, state) => {
    expect(value(gen1({ rollers: [roller] }), 'cover:0', 'state')?.value).toBe(state);
  });

  it('knows no position while the roller does not', () => {
    const roller = gen1({
      rollers: [{ state: 'stop', positioning: true, current_pos: 101, power: 3, is_valid: true }],
    });
    expect(offered(roller)).toEqual(['cover:0 state,position,power | open,close,stop,position | ']);
    expect(value(roller, 'cover:0', 'position')?.reason).toBe('out_of_range');
  });

  it('knows double and triple pushes only of the devices that count them', () => {
    const status = { inputs: [{ input: 1, event: '', event_cnt: 0 }, { input: 2 }] };
    expect(offered(gen1(status, 'SHSW-1'))).toEqual(['input:0 on |  | short,long', 'input:1 on |  | ']);
    expect(offered(gen1(status, 'SHIX3-1'))[0]).toBe('input:0 on |  | short,double,triple,long');
    expect(value(gen1(status), 'input:0', 'on')).toEqual(known(true));
    expect(value(gen1(status), 'input:1', 'on')?.reason).toBe('malformed');
  });

  it('makes a meter that two outputs or a roller share a part of its own', () => {
    const shared = gen1({ relays: [{ ison: true }, { ison: false }], meters: [meter(1, 1)] });
    expect(offered(shared)[2]).toBe('meter:0 power,energy |  | ');
    expect(offered(gen1({ relays: [{}], lights: [{}], meters: [meter(1, 1)] }))[2]).toBe('meter:0 power,energy |  | ');
  });

  it('reads energy meters in Wh', () => {
    const status = { relays: [{ ison: true }], emeters: [meter(100, 1500, { voltage: 230, current: 0.4 })] };
    expect(offered(gen1(status))[1]).toBe('emeter:0 power,energy,voltage,current |  | ');
    expect(value(gen1(status), 'emeter:0', 'energy')).toEqual(known(1.5));
  });

  it('gives no value for a reading the meter calls invalid, but still the output', () => {
    const invalid = gen1({ relays: [{ ison: true }], meters: [meter(0, 0, { is_valid: false })] });
    expect(value(invalid, 'switch:0', 'power')).toEqual({ value: null, reason: 'invalid_reading' });
    expect(value(invalid, 'switch:0', 'on')).toEqual(known(true));
  });
});

describe('stored components', () => {
  it('reads back what was stored', () => {
    const components = componentsOf(gen2({ 'cover:0': { state: 'open' }, 'input:1': { state: null } }));
    expect(parseComponents(JSON.stringify(components))).toEqual(components);
  });

  it('takes nothing it does not know', () => {
    expect(parseComponents(null)).toEqual([]);
    expect(parseComponents('{')).toEqual([]);
    expect(parseComponents('{}')).toEqual([]);
    expect(
      parseComponents('[null, {"kind":"switch"}, {"kind":"switch","id":0,"states":["on","new"],"actions":1}]'),
    ).toEqual([{ kind: 'switch', id: 0, states: ['on'], actions: [], events: [] }]);
  });
});

describe('partial status', () => {
  it('keeps what a notification leaves out and takes null as gone', () => {
    const before = {
      'switch:0': { output: true, apower: 5, aenergy: { total: 10, minute_ts: 1 } },
      sys: { uptime: 1 },
    };
    const merged = mergeStatus(before, { ts: 2, 'switch:0': { id: 0, apower: null, aenergy: { total: 11 } } });
    expect(merged).toEqual({
      ts: 2,
      'switch:0': { id: 0, output: true, apower: null, aenergy: { total: 11, minute_ts: 1 } },
      sys: { uptime: 1 },
    });
    expect(before['switch:0'].apower).toBe(5);
    expect(gen2(mergeStatus(before, { 'switch:0': null }))).toEqual([]);
  });

  it('takes a status of any depth', () => {
    const deep = () => JSON.parse('{"a":'.repeat(50_000) + '1' + '}'.repeat(50_000));
    expect(() => mergeStatus(deep(), deep())).not.toThrow();
  });
});
