import { SETUPS } from '../drivers/bambu/fake-ams.test-utils';
import { filamentState, materials } from '../drivers/bambu/filament';
import { modelOfSerial } from '../drivers/bambu/models';
import type { Capability, FilamentAnswer, PrinterSnapshot, PrinterState } from '../drivers/contract';
import { reachable } from '../testing/fake-brand.test-utils';
import { PRINTERS_AUDIT_DOMAIN } from '../audit';
import { PrinterFailure } from './failure';
import { auditOf, checkOperation, type Operation } from './operations';

const HANDLING: Capability[] = [
  'load',
  'slot-settings',
  'rfid',
  'drying',
  'filament-retry',
  'extrude',
  'move',
  'nozzle-heat',
  'bed-heat',
];

/** An H2S with a warm nozzle and slot 1 loaded, unless `patch` says otherwise. */
const h2s = (patch: Partial<PrinterSnapshot> = {}): PrinterSnapshot =>
  reachable({
    capabilities: new Set(HANDLING),
    materials: materials(SETUPS.pro).map((slot) => ({ ...slot, active: slot.slot === 0 })),
    filament: filamentState(SETUPS.pro, modelOfSerial('093')),
    homed: true,
    temperatures: { nozzle: 220, nozzleTarget: 220, bed: 22, bedTarget: 0, chamber: null },
    ...patch,
  });

const refusal = (snapshot: PrinterSnapshot, operation: Operation): string | null => {
  try {
    checkOperation(snapshot, operation);
    return null;
  } catch (error) {
    return error instanceof PrinterFailure ? error.code : String(error);
  }
};

const LOAD: Operation = { type: 'load', slot: 1 };
const SLOT: Operation = { type: 'slot', slot: 1, material: 'PETG', color: '#0a2989' };
const DRY: Operation = { type: 'dry', changer: 0, temperature: 55, hours: 8 };
const MOVE: Operation = { type: 'move', axis: 'x', millimetres: 10 };
const EXTRUDE: Operation = { type: 'extrude', millimetres: 10 };
const HEAT: Operation = { type: 'temperature', heater: 'nozzle', celsius: 220 };
const ALLOWED_PAUSED: Operation[] = [LOAD, { type: 'unload' }, SLOT, { type: 'rfid', slot: 1 }, EXTRUDE, HEAT];
const ALL: Operation[] = [...ALLOWED_PAUSED, DRY, { type: 'home' }, MOVE];

describe('when a command for filament or movement is taken', () => {
  it.each<PrinterState>(['idle', 'finished', 'cancelled', 'failed'])('takes everything while %s', (state) => {
    for (const operation of ALL)
      expect([operation.type, refusal(h2s({ state }), operation)]).toEqual([operation.type, null]);
  });

  it.each<[PrinterState | null, string]>([
    ['preparing', 'busy'],
    ['printing', 'busy'],
    ['error', 'printer_error'],
    [null, 'busy'],
  ])('takes nothing while %s', (state, code) => {
    for (const operation of ALL)
      expect([operation.type, refusal(h2s({ state }), operation)]).toEqual([operation.type, code]);
  });

  it('never moves the head across a paused print', () => {
    const paused = h2s({ state: 'paused' });
    for (const operation of ALLOWED_PAUSED) expect(refusal(paused, operation)).toBeNull();
    for (const operation of [MOVE, { type: 'home' }, DRY] as const)
      expect(refusal(paused, operation)).toBe('not_while_paused');
  });

  it.each<[Operation, Capability]>([
    [LOAD, 'load'],
    [{ type: 'unload' }, 'load'],
    [SLOT, 'slot-settings'],
    [{ type: 'rfid', slot: 1 }, 'rfid'],
    [DRY, 'drying'],
    [EXTRUDE, 'extrude'],
    [{ type: 'home' }, 'move'],
    [MOVE, 'move'],
    [HEAT, 'nozzle-heat'],
    [{ ...HEAT, heater: 'bed', celsius: 60 } as Operation, 'bed-heat'],
  ])('takes %j only from a printer with "%s"', (operation, capability) => {
    expect(refusal(h2s({ capabilities: new Set([capability]) }), operation)).toBeNull();
    const others = new Set(HANDLING.filter((name) => name !== capability));
    expect(refusal(h2s({ capabilities: others }), operation)).toBe('not_supported');
  });

  it('refuses what the printer cannot do', () => {
    for (const operation of ALL) expect(refusal(h2s({ capabilities: new Set() }), operation)).toBe('not_supported');
  });

  it('waits for a change of filament, also with the temperatures', () => {
    const { filament } = h2s();
    const changing = h2s({ filament: { ...filament, operation: { step: 'loading', slot: 1 } } });
    // Also with heating: the printer sets the nozzle itself and would ignore it.
    for (const operation of ALL) expect(refusal(changing, operation)).toBe('filament_running');
  });

  it('can only stop drying while filament is dried', () => {
    const { filament } = h2s();
    const [changer] = filament.changers;
    const drying = h2s({
      filament: {
        ...filament,
        changers: [{ ...changer, drying: { active: true, minutesLeft: 60, maxTemperature: 65, blocked: null } }],
      },
    });
    for (const operation of [LOAD, MOVE, EXTRUDE, DRY]) expect(refusal(drying, operation)).toBe('drying_running');
    // Whatever the printer does: drying goes on beside a print too.
    for (const state of ['idle', 'printing', 'paused', 'error', null] as const)
      expect([state, refusal({ ...drying, state }, { type: 'dry-stop', changer: 0 })]).toEqual([state, null]);
    // A question of the printer gets its answer all the same.
    const problem = { code: 'waiting', text: null, answers: ['retry', 'abort'] } as const;
    const asking = { ...drying, filament: { ...drying.filament, problem } };
    for (const type of ['retry', 'abort'] as const) expect(refusal(asking, { type })).toBeNull();
    expect(refusal(h2s(), { type: 'dry-stop', changer: 0 })).toBe('not_drying');
  });

  it('only takes an answer while a change of filament waits for one', () => {
    const { filament } = h2s();
    const problem = { code: 'waiting', text: null } as const;
    const waiting = h2s({ filament: { ...filament, problem: { ...problem, answers: ['retry', 'abort'] } } });
    for (const operation of ALL) expect(refusal(waiting, operation)).toBe('filament_waiting');
    // A paused print waits too, but there is no change to be cancelled.
    const paused = h2s({ state: 'paused', filament: { ...filament, problem: { ...problem, answers: ['retry'] } } });
    for (const operation of ALLOWED_PAUSED) expect(refusal(paused, operation)).toBeNull();
  });

  it('goes on only when the printer waits for it', () => {
    const { filament } = h2s();
    const answers = ['retry', 'done', 'abort'] as const;
    const waiting = (some: readonly FilamentAnswer[]) =>
      h2s({ filament: { ...filament, problem: { code: 'waiting', text: null, answers: some } } });
    for (const type of answers) {
      expect(refusal(waiting([type]), { type })).toBeNull();
      expect(refusal(h2s(), { type })).toBe('no_filament_problem');
    }
    // Not an answer to this question.
    expect(refusal(waiting(['retry']), { type: 'done' })).toBe('no_filament_problem');
    expect(refusal(waiting(['retry', 'abort']), { type: 'done' })).toBe('filament_waiting');
  });
});

describe('what a command may contain', () => {
  it.each<[string, Operation, string | null]>([
    ['the loaded slot', { type: 'load', slot: 0 }, 'slot_active'],
    ['an empty slot', { type: 'load', slot: 2 }, 'slot_empty'],
    ['a slot that is not there', { type: 'load', slot: 77 }, 'slot_missing'],
    ['no slot although there are some', { type: 'load', slot: null }, 'slot_missing'],
    ['the external spool over a slot of the AMS', { type: 'load', slot: 254 }, 'unload_first'],
    ['a spool with a tag', { ...SLOT, slot: 3 }, 'spool_identified'],
    ['settings of an empty slot', { ...SLOT, slot: 2 }, 'slot_empty'],
    ['settings of the external spool', { ...SLOT, slot: 254 }, null],
    ['a material nobody knows', { ...SLOT, material: 'PLA2' }, 'material_unknown'],
    ['G-code as a material', { ...SLOT, material: 'PLA\nM112' }, 'material_unknown'],
    ['G-code as a colour', { ...SLOT, color: '#ffffff\nM112' }, 'color_invalid'],
    ['the tag of the external spool', { type: 'rfid', slot: 254 }, 'not_supported'],
    ['the tag of an empty slot', { type: 'rfid', slot: 2 }, 'slot_empty'],
    ['drying below 45 °C', { ...DRY, temperature: 44 }, 'temperature_range'],
    ['drying above 65 °C', { ...DRY, temperature: 66 }, 'temperature_range'],
    ['drying for no time', { ...DRY, hours: 0 }, 'drying_hours'],
    ['drying for more than a day', { ...DRY, hours: 25 }, 'drying_hours'],
    ['another changer', { ...DRY, changer: 4 }, 'not_supported'],
    ['20 mm', { ...MOVE, millimetres: 20 }, 'distance_invalid'],
    ['50 mm along Y', { type: 'move', axis: 'y', millimetres: -50 }, null],
    ['50 mm along Z', { type: 'move', axis: 'z', millimetres: 50 }, 'distance_invalid'],
    ['an axis that is none', { type: 'move', axis: 'e' as 'x', millimetres: 10 }, 'distance_invalid'],
    ['100 mm of filament', { type: 'extrude', millimetres: 100 }, 'distance_invalid'],
    ['50 mm of filament back', { type: 'extrude', millimetres: -50 }, null],
    ['the nozzle off', { ...HEAT, celsius: 0 }, null],
    ['the nozzle at 149 °C', { ...HEAT, celsius: 149 }, 'heat_range'],
    ['the nozzle at 301 °C', { ...HEAT, celsius: 301 }, 'heat_range'],
    ['half a degree', { ...HEAT, celsius: 220.5 }, 'heat_range'],
    ['the bed at 111 °C', { type: 'temperature', heater: 'bed', celsius: 111 }, 'heat_range'],
    ['the bed at 30 °C', { type: 'temperature', heater: 'bed', celsius: 30 }, null],
  ])('checks %s', (_what, operation, code) => {
    expect(refusal(h2s(), operation)).toBe(code);
  });

  it('keeps to a lower maximum of the printer', () => {
    const small = h2s({ maxTemperatures: { nozzle: 260, bed: 80 } });
    expect(refusal(small, { ...HEAT, celsius: 260 })).toBeNull();
    expect(refusal(small, { ...HEAT, celsius: 261 })).toBe('heat_range');
    expect(refusal(small, { type: 'temperature', heater: 'bed', celsius: 81 })).toBe('heat_range');
    // Never more than the general limit.
    expect(refusal(h2s({ maxTemperatures: { nozzle: 350, bed: 120 } }), { ...HEAT, celsius: 320 })).toBe('heat_range');
  });

  it('does not push cold filament', () => {
    const at = (nozzle: number | null) =>
      h2s({ temperatures: { nozzle, nozzleTarget: 220, bed: null, bedTarget: null, chamber: null } });
    expect(refusal(at(169), EXTRUDE)).toBe('nozzle_cold');
    expect(refusal(at(null), EXTRUDE)).toBe('nozzle_cold');
    expect(refusal(at(170), EXTRUDE)).toBeNull();
  });

  it('moves only once the printer knows where its axes are', () => {
    expect(refusal(h2s({ homed: false }), MOVE)).toBe('not_homed');
    expect(refusal(h2s({ homed: false }), { type: 'home' })).toBeNull();
    // Then the printer's own answer decides.
    expect(refusal(h2s({ homed: null }), MOVE)).toBeNull();
  });

  it('needs something to unload', () => {
    const { materials: slots } = h2s();
    expect(refusal(h2s({ materials: slots.map((slot) => ({ ...slot, active: false })) }), { type: 'unload' })).toBe(
      'nothing_loaded',
    );
    expect(refusal(h2s({ materials: [] }), { type: 'unload' })).toBeNull();
    expect(refusal(h2s({ materials: [] }), { type: 'load', slot: null })).toBeNull();
  });

  it.each([
    ['power', 'drying_no_power'],
    ['filament', 'drying_filament_out'],
    ['other', 'drying_blocked'],
  ] as const)('says why drying cannot begin: %s', (blocked, code) => {
    const { filament } = h2s();
    const changers = [
      { ...filament.changers[0], drying: { active: false, minutesLeft: null, maxTemperature: 65, blocked } },
    ];
    expect(refusal(h2s({ filament: { ...filament, changers } }), DRY)).toBe(code);
    // Unloading is how filament gets out of the way.
    expect(refusal(h2s({ filament: { ...filament, changers } }), { type: 'unload' })).toBeNull();
  });
});

it('has an audit action for every command', () => {
  const operations: Operation[] = [
    ...ALL,
    { type: 'dry-stop', changer: 0 },
    { type: 'retry' },
    { type: 'done' },
    { type: 'abort' },
  ];
  expect(operations.map((operation) => auditOf(operation).action)).toEqual([
    'filament_loaded',
    'filament_unloaded',
    'slot_changed',
    'spool_read',
    'extruded',
    'temperature_set',
    'drying_started',
    'homed',
    'moved',
    'drying_stopped',
    'filament_continued',
    'filament_continued',
    'filament_cancelled',
  ]);
  // The audit service drops an event with a detail that is not declared.
  const declared = PRINTERS_AUDIT_DOMAIN.actions.find(({ action }) => action === 'printers.moved')?.details ?? {};
  for (const operation of operations)
    expect(Object.keys(declared)).toEqual(expect.arrayContaining(Object.keys(auditOf(operation).detail)));
});
