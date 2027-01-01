// The printer's reports are deltas: they are merged into one picture, and the picture is read into a snapshot.
import type { Heater } from '../../../shared/filament/limits';
import type { PrinterState, PrinterTemperatures } from '../contract';
import { asNumber, asObject, asText, clampPercent } from '../shared/values';
import { CANCEL_ERRORS, hmsFaults } from './faults';
import type { BambuModel } from './models';

export type Report = Record<string, unknown>;

/** Arrays whose entries are updated one by one, and the field that tells the entries apart. */
const KEYED_ARRAYS: Record<string, string> = { ams: 'id', tray: 'id', lights_report: 'node' };

/** Far more than any printer sends: a printer that sends rubbish must not fill the memory. */
const MAX_ENTRIES = 1000;

function mergeArray(previous: unknown[], next: unknown[], key: string): unknown[] {
  const merged = [...previous];
  for (const item of next) {
    const entry = asObject(item);
    const at = entry ? merged.findIndex((known) => asObject(known)?.[key] === entry[key]) : -1;
    if (at >= 0) merged[at] = mergeReport(merged[at] as Report, entry as Report);
    else if (merged.length < MAX_ENTRIES) merged.push(item);
  }
  return merged;
}

/** A new object with `delta` laid over `state`. Falsy values count: `mc_percent: 0` replaces 50. */
export function mergeReport(state: Report, delta: Report): Report {
  const result: Report = { ...state };
  const full = Object.keys(state).length >= MAX_ENTRIES;
  for (const [key, value] of Object.entries(delta)) {
    if (key === '__proto__' || key === 'constructor' || (full && !Object.hasOwn(state, key))) continue;
    const known = result[key];
    if (asObject(value) && asObject(known)) result[key] = mergeReport(known as Report, value as Report);
    else if (Array.isArray(value) && Array.isArray(known) && Object.hasOwn(KEYED_ARRAYS, key)) {
      result[key] = mergeArray(known, value, KEYED_ARRAYS[key]);
    } else result[key] = value;
  }
  return result;
}

const TERMINAL: readonly PrinterState[] = ['finished', 'cancelled', 'failed'];

/** Codes of the serious messages on the printer right now. */
export const seriousMessages = (print: Report): string[] =>
  hmsFaults(print)
    .filter((fault) => fault.severity === 'serious')
    .map((fault) => fault.code);

/**
 * `previous` keeps a finished, cancelled or failed job until the next one. `standing` are the serious messages the job
 * began with: they did not end it. An H2S says `FAILED` about a second before it says that the print was cancelled.
 */
export function printState(
  print: Report,
  previous: PrinterState | null,
  standing: readonly string[] = [],
): PrinterState | null {
  const gcodeState = asText(print['gcode_state'])?.toUpperCase();
  switch (gcodeState) {
    case 'IDLE':
      return previous && TERMINAL.includes(previous) ? previous : 'idle';
    case 'PREPARE':
    case 'SLICING':
      return 'preparing';
    case 'RUNNING': {
      // Heating, levelling and the like before the first layer.
      const stage = asNumber(print['stg_cur']);
      const busy = stage !== null && stage !== 0 && stage !== -1 && stage !== 255;
      return busy && !asNumber(print['layer_num']) ? 'preparing' : 'printing';
    }
    case 'PAUSE':
      return 'paused';
    case 'FINISH':
      return 'finished';
    case 'FAILED': {
      const error = asNumber(print['print_error']) ?? 0;
      // Reminders and notes stay in the list for weeks; only a serious message is a reason to stop.
      const stopped = seriousMessages(print).some((code) => !standing.includes(code));
      return CANCEL_ERRORS.includes(error) || (error === 0 && !stopped) ? 'cancelled' : 'failed';
    }
    default:
      return previous;
  }
}

/** What a report still says about the job before: deltas leave it there until the printer says something new. */
const LAST_JOB = ['mc_percent', 'mc_remaining_time', 'layer_num', 'gcode_start_time', 'task_id', 'subtask_id'];

/** Whether this delta begins a print after one that has ended. */
export function startsJob(state: PrinterState | null, delta: Report): boolean {
  const gcodeState = asText(delta['gcode_state'])?.toUpperCase();
  if (!state || !['PREPARE', 'SLICING', 'RUNNING'].includes(gcodeState ?? '')) return false;
  return state === 'idle' || TERMINAL.includes(state);
}

/** The report as the next job begins: at 0 %, since the printer does not repeat a percentage that stays the same. */
export const withoutLastJob = (report: Report): Report => ({
  ...Object.fromEntries(Object.entries(report).filter(([key]) => !LAST_JOB.includes(key))),
  mc_percent: 0,
});

export function temperatures(print: Report, model: BambuModel): PrinterTemperatures {
  // H2 firmware packs the chamber value into the low 16 bits of `device.ctc.info.temp`.
  const packed = asNumber(asObject(asObject(asObject(print['device'])?.['ctc'])?.['info'])?.['temp']);
  const chamber = packed === null ? asNumber(print['chamber_temper']) : packed & 0xffff;
  return {
    nozzle: asNumber(print['nozzle_temper']),
    nozzleTarget: asNumber(print['nozzle_target_temper']),
    bed: asNumber(print['bed_temper']),
    bedTarget: asNumber(print['bed_target_temper']),
    chamber: model.chamberSensor ? chamber : null,
  };
}

export const progress = (print: Report): number | null => clampPercent(asNumber(print['mc_percent']));

export function chamberLight(print: Report): boolean | null {
  const lights = Array.isArray(print['lights_report']) ? print['lights_report'] : [];
  const mode = lights.map(asObject).find((light) => light?.['node'] === 'chamber_light')?.['mode'];
  return typeof mode === 'string' ? mode !== 'off' : null;
}

/** One bit of a hexadecimal string, as the firmware packs its flags; null when it does not report them. */
export const bit = (bits: unknown, index: number): boolean | null => {
  if (typeof bits !== 'string' || !/^[0-9a-f]+$/i.test(bits) || !Number.isInteger(index)) return null;
  if (index < 0 || index > 255) return null;
  return ((BigInt(`0x${bits}`) >> BigInt(index)) & 1n) === 1n;
};

/** Whether X, Y and Z are known. */
export function homed(print: Report): boolean | null {
  const flags = asNumber(print['home_flag']);
  return flags === null ? null : (flags & 0b111) === 0b111;
}

const highest = (range: unknown): number | null =>
  Array.isArray(range) && range.length > 1 ? asNumber(range[1]) : null;

export const highestNozzle = (print: Report): number | null => highest(print['nozzle_temp_range']);

/** The highest temperatures the firmware allows, where it says so. */
export const maxTemperatures = (print: Report, model: BambuModel): Record<Heater, number | null> => ({
  nozzle: highestNozzle(print),
  bed: highest(print['bed_temp_range']) ?? model.maxBed,
});

/** The fitted nozzle's diameter in mm; the H2 series tells it per nozzle, the first is the one a print uses. */
export function nozzleDiameter(print: Report): number | null {
  const nozzles = asObject(asObject(print['device'])?.['nozzle'])?.['info'];
  const first = Array.isArray(nozzles) ? asObject(nozzles[0]) : null;
  const diameter = asNumber(print['nozzle_diameter']) ?? asNumber(first?.['diameter']);
  return diameter !== null && diameter > 0 && diameter < 3 ? diameter : null;
}

/**
 * Whether the firmware insists on signed commands (bit 29 of the hex string `print.fun`), which it does unless
 * Developer Mode is on. Null when the firmware does not report it.
 */
export function signatureRequired(print: Report): boolean | null {
  return bit(print['fun'], 29);
}
