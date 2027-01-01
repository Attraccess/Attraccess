// The printer's reports are deltas: they are merged into one picture, and the picture is read into a snapshot.
import { EXTERNAL_SPOOL_SLOT, type MaterialSlot, type PrinterState, type PrinterTemperatures } from '../contract';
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

export const withoutLastJob = (report: Report): Report =>
  Object.fromEntries(Object.entries(report).filter(([key]) => !LAST_JOB.includes(key)));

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

function color(value: unknown): string | null {
  const match = /^([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(typeof value === 'string' ? value : '');
  // Fully transparent black is what an unset spool reports.
  if (!match || (match[1] === '000000' && match[2] === '00')) return null;
  return `#${match[1].toLowerCase()}`;
}

const bit = (bits: unknown, index: number): boolean | null => {
  if (typeof bits !== 'string' || !/^[0-9a-f]+$/i.test(bits) || index > 255) return null;
  return ((BigInt(`0x${bits}`) >> BigInt(index)) & 1n) === 1n;
};

/** `GFA01` for PLA Matte: Bambu's number of a filament, also of the generic ones. */
const filamentId = (tray: Report | null): string | null => {
  const id = asText(tray?.['tray_info_idx'], 20);
  return id && /^\w+$/.test(id) ? id : null;
};

function slot(number: number, name: string, tray: Report | null, loaded: boolean): MaterialSlot {
  const id = loaded ? filamentId(tray) : null;
  return {
    slot: number,
    name,
    type: loaded ? asText(tray?.['tray_type'], 30) : null,
    color: loaded ? color(tray?.['tray_color']) : null,
    loaded,
    ...(id ? { filamentId: id } : {}),
  };
}

export const FIRST_AMS_HT = 128;

/** A single spool holder is 254 on older printers and 255 on the P2S and the H2S; an H2D has both. */
const EXTERNAL_IDS = [EXTERNAL_SPOOL_SLOT, 255];

function externalTray(print: Report): Report | null {
  const virtual = Array.isArray(print['vir_slot']) ? print['vir_slot'].map(asObject) : [];
  for (const id of EXTERNAL_IDS) {
    const tray = virtual.find((item) => asNumber(item?.['id']) === id);
    if (tray) return tray;
  }
  return asObject(print['vt_tray']);
}

/** The number the printer itself gives its spool holder; the plugin always says `EXTERNAL_SPOOL_SLOT`. */
export function externalSpoolId(print: Report): number | null {
  const id = asNumber(externalTray(print)?.['id']);
  return id !== null && EXTERNAL_IDS.includes(id) ? id : null;
}

/** AMS trays (numbered unit * 4 + tray; an AMS HT by its own id) and then the external spool. */
export function materials(print: Report): MaterialSlot[] {
  const ams = asObject(print['ams']);
  const units = Array.isArray(ams?.['ams']) ? ams['ams'].map(asObject) : [];
  const slots: MaterialSlot[] = [];
  for (const unit of units) {
    const unitId = asNumber(unit?.['id']);
    // The bit fields number only the units with four trays by their id; an AMS HT has the ids from 128.
    const single = (unitId ?? 0) >= FIRST_AMS_HT;
    if (!unit || unitId === null || (!single && bit(ams?.['ams_exist_bits'], unitId) === false)) continue;
    const trays = Array.isArray(unit['tray']) ? unit['tray'].map(asObject) : [];
    for (const tray of trays) {
      const trayId = asNumber(tray?.['id']);
      if (!tray || trayId === null) continue;
      const number = single ? unitId : unitId * 4 + trayId;
      const loaded = (single ? null : bit(ams?.['tray_exist_bits'], number)) ?? Boolean(tray['tray_type']);
      slots.push(slot(number, `Slot ${slots.length + 1}`, tray, loaded));
    }
  }
  const external = externalTray(print);
  if (external) slots.push(slot(EXTERNAL_SPOOL_SLOT, 'External spool', external, Boolean(external['tray_type'])));
  return slots;
}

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
