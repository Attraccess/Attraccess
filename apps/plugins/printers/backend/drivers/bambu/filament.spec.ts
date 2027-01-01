import { SETUPS, heads, tray, unit, UNIT } from './fake-ams.test-utils';
import { filamentState, hasTwoNozzles, materials } from './filament';
import { modelOfSerial } from './models';
import type { Report } from './report';

const H2S = modelOfSerial('093');
const A1 = modelOfSerial('039');
const names = (print: Report) => materials(print).map(({ slot, name, loaded }) => [slot, name, loaded]);

/** As an H2S reports its extruder while it reads slot 4, and with the filament of slot 4 in it. */
const READ_ONLY = { id: 0, info: 0b10000001000, snow: 3, star: 65535 };
const ARRIVED = { id: 0, info: 0b10000001110, snow: 3, star: 3 };

describe('the material system of a Bambu Lab printer', () => {
  it('lists the slots of an AMS and what is known about their spools', () => {
    const slots = materials(SETUPS.pro);
    expect(names(SETUPS.pro)).toEqual([
      [0, 'A1', true],
      [1, 'A2', true],
      [2, 'A3', false],
      [3, 'A4', true],
      // The firmware calls it 255.
      [254, 'External spool', false],
    ]);
    expect(slots[0]).toMatchObject({ type: 'ABS', color: '#c1c1c1', identified: false, remainingPercent: null });
    expect(slots[3]).toMatchObject({
      type: 'PLA',
      identified: true,
      remainingPercent: 6,
      drying: { temperature: 55, hours: 8 },
      changer: 0,
    });
    expect(slots[4].changer).toBeNull();
  });

  it.each([
    ['older firmware', { ...SETUPS.ams, ams: { ...SETUPS.ams.ams, tray_now: '3' } }, [3]],
    ['newer firmware', { ...SETUPS.pro, device: heads(3) }, [3]],
    ['an AMS HT', { ...SETUPS.ht, device: heads(128 << 8) }, [128]],
    ['the external spool of newer firmware', { ...SETUPS.pro, device: heads(0xff00) }, [254]],
    ['the external spool of older firmware', { ...SETUPS.spool, ams: { ams: [], tray_now: '254' } }, [254]],
    ['nothing on newer firmware', { ...SETUPS.pro, device: heads(65535) }, []],
    ['nothing in the sensor', { ...SETUPS.spool, ams: { ams: [], tray_now: '254' }, hw_switch_state: 0 }, []],
    ['a slot only named while it is read', { ...SETUPS.pro, device: { extruder: { info: [READ_ONLY] } } }, []],
    ['filament that arrived', { ...SETUPS.pro, device: { extruder: { info: [ARRIVED] } } }, [3]],
    [
      'an AMS slot without filament in the sensor',
      { ...SETUPS.ams, ams: { ...SETUPS.ams.ams, tray_now: '3' }, hw_switch_state: 2 },
      [],
    ],
    ['two nozzles', { ...SETUPS.twoNozzles, device: heads(1, 3) }, [1, 3]],
  ])('knows which filament is in the print head: %s', (_what, print, active) => {
    expect(
      materials(print as Report)
        .filter((slot) => slot.active)
        .map(({ slot }) => slot),
    ).toEqual(active);
  });

  it('keeps the external spool of a printer with two nozzles', () => {
    const unknown = modelOfSerial('');
    expect(hasTwoNozzles(SETUPS.twoNozzles, unknown)).toBe(true);
    expect(hasTwoNozzles(SETUPS.pro, unknown)).toBe(false);
    // Before its first full report, the model alone tells.
    expect(hasTwoNozzles({}, { ...unknown, dualNozzle: true })).toBe(true);
    expect(materials(SETUPS.twoNozzles).at(-1)?.slot).toBe(254);
  });

  it('names the changers and tells their climate', () => {
    const { changers } = filamentState(SETUPS.ht, H2S);
    expect(changers).toEqual([
      expect.objectContaining({ id: 0, name: 'AMS 2 Pro', humidityPercent: 37, temperature: 24 }),
      expect.objectContaining({ id: 128, name: 'AMS HT' }),
    ]);
    expect(changers.map((changer) => changer.drying?.maxTemperature)).toEqual([65, 85]);
    const two = { ams: { ams: [unit(0, UNIT.ams, [tray(0)]), unit(1, UNIT.ams, [tray(0)])] } };
    expect(filamentState(two, H2S).changers.map(({ name }) => name)).toEqual(['AMS 1', 'AMS 2']);
    // A level from 1 to 5 is no percentage, and an AMS lite measures nothing.
    expect(filamentState(SETUPS.ams, H2S).changers[0]).toMatchObject({ humidityPercent: null, drying: null });
    expect(filamentState(SETUPS.lite, A1).changers[0]).toMatchObject({ name: 'AMS lite', temperature: null });
  });

  const dryingOf = (extra: Report, model = H2S, print: Report = {}) =>
    filamentState({ ...print, ams: { ams: [unit(0, UNIT.pro, [], extra)] } }, model).changers[0].drying;

  it('tells drying, how long it takes and why it cannot begin', () => {
    expect(dryingOf({})).toMatchObject({ active: false, minutesLeft: null, blocked: null });
    expect(dryingOf({ info: '10001023', dry_time: 90 })).toMatchObject({ active: true, minutesLeft: 90 });
    expect(dryingOf({ dry_sf_reason: [1] })?.blocked).toBe('power');
    expect(dryingOf({ dry_sf_reason: [3] })?.blocked).toBe('filament');
    expect(dryingOf({ dry_sf_reason: [0] })?.blocked).toBe('other');
    // "Drying already" is no obstacle but what is shown.
    expect(dryingOf({ info: '10001023', dry_sf_reason: [6] })?.blocked).toBeNull();
  });

  it('offers drying on an A1 or P1 only with firmware that does it', () => {
    expect(dryingOf({}, A1)).toBeNull();
    expect(dryingOf({}, A1, { fun2: '20' })).not.toBeNull();
  });

  it.each([
    [0x0102, 'heating'],
    [0x0103, 'cutting'],
    [0x0104, 'unloading'],
    [0x0105, 'loading'],
    [0x0107, 'purging'],
    [0x0109, 'switching'],
    [0x0200, 'reading'],
  ])('reads the running step %i', (status, step) => {
    const print = { ...SETUPS.pro, ams_status: status, device: heads(1) };
    expect(filamentState(print, H2S).operation?.step).toBe(step);
  });

  it('reads a tag although the status says nothing', () => {
    const print = (bits: string) => ({
      ...SETUPS.pro,
      ams_status: 0,
      ams: { ...SETUPS.pro.ams, tray_reading_bits: bits },
    });
    expect(filamentState(print('8'), H2S).operation).toEqual({ step: 'reading', slot: 3 });
    expect(filamentState(print('0'), H2S).operation).toBeNull();
  });

  it.each([0, 0x0100, 0x0300, 0x0402])('sees no operation in %i', (status) => {
    expect(filamentState({ ...SETUPS.pro, ams_status: status }, H2S).operation).toBeNull();
  });

  it('waits for somebody after a filament problem instead of working', () => {
    const print = { ams_status: 0x0105, print_error: 0x07008011, gcode_state: 'IDLE' };
    expect(filamentState(print, H2S)).toMatchObject({
      operation: null,
      problem: { code: 'waiting', text: { en: 'Print error 0700-8011' } },
    });
    // With Bambu's own text for the number where it is known.
    const known = { en: 'The AMS has run out.', de: 'Das AMS ist leer.' };
    expect(filamentState(print, H2S, (code) => (code === '07008011' ? known : null)).problem?.text).toEqual({
      en: 'The AMS has run out. (0700-8011)',
      de: 'Das AMS ist leer. (0700-8011)',
    });
    // The print is over, and nothing waits any more.
    expect(filamentState({ ...print, ams_status: 0, gcode_state: 'FAILED' }, H2S).problem).toBeNull();
    // Another part of the printer.
    expect(filamentState({ ...print, print_error: 0x03008011 }, H2S).problem).toBeNull();
  });

  it.each([
    ['to pull the filament out', 0x07ffc003, 'IDLE', /^Pull the filament out/, ['retry', 'abort']],
    ['to push the filament in', 0x07ff8006, 'IDLE', /^Push the filament/, ['retry', 'abort']],
    ['whether filament came out', 0x07ff8007, 'IDLE', /^Look at the nozzle/, ['retry', 'done', 'abort']],
    ['for a spool during a print', 0x07008011, 'PAUSE', /run out/, ['retry']],
    ['for the changer to be freed', 0x12008006, 'IDLE', /does not reach/, ['retry', 'abort']],
    ['for something the plugin does not know', 0x07008099, 'IDLE', undefined, ['retry', 'abort']],
  ])('asks %s', (_what, error, state, advice, answers) => {
    const { problem } = filamentState({ ams_status: 0x0105, print_error: error, gcode_state: state }, H2S);
    expect(problem?.answers).toEqual(answers);
    if (advice) expect(problem?.advice?.en).toMatch(advice);
    else expect(problem?.advice).toBeUndefined();
  });
});
