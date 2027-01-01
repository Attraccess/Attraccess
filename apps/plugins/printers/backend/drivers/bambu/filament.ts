// The material system in a report: AMS units, their slots, the external spool and what is being done with them.
import { DRY_CELSIUS, DRY_CELSIUS_HT } from '../../../shared/filament/limits';
import {
  EXTERNAL_SPOOL_SLOT,
  type ChangerDrying,
  type FilamentOperation,
  type FilamentProblem,
  type FilamentState,
  type FilamentStep,
  type MaterialChanger,
  type MaterialSlot,
} from '../contract';
import { asNumber, asObject, asText } from '../shared/values';
import { type ErrorText, isAboutFilament, printFault } from './faults';
import { adviceFor, answersTo } from './filament-problems';
import type { BambuModel } from './models';
import { bit, type Report } from './report';

export const FIRST_AMS_HT = 128;
/** The spool holder of the P2S and the H2S is 255, that of older printers 254; an H2D has both. The plugin keeps 254. */
const NEW_EXTERNAL_ID = 255;

/** Bits 0 to 3 of a unit's `info`. */
const AMS_LITE = 2;
const AMS_2_PRO = 3;
const AMS_HT = 4;
const UNIT_NAMES: Record<number, string> = { [AMS_LITE]: 'AMS lite', [AMS_2_PRO]: 'AMS 2 Pro', [AMS_HT]: 'AMS HT' };

function color(value: unknown): string | null {
  const match = /^([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(typeof value === 'string' ? value : '');
  // Fully transparent black is what an unset spool reports.
  if (!match || (match[1] === '000000' && match[2] === '00')) return null;
  return `#${match[1].toLowerCase()}`;
}

const list = (value: unknown): Report[] =>
  Array.isArray(value) ? value.map(asObject).filter((item): item is Report => item !== null) : [];

const extruders = (print: Report): Report[] => list(asObject(asObject(print['device'])?.['extruder'])?.['info']);

/** Two nozzles take their filament from different slots, which the plugin cannot tell apart yet. */
export const hasTwoNozzles = (print: Report, model: BambuModel): boolean =>
  !!model.dualNozzle || extruders(print).length > 1;

/** Newer firmware counts the external spool as unit 255. */
export const countsExternalAs255 = (print: Report): boolean =>
  Array.isArray(print['vir_slot']) || ['cfg', 'fun', 'aux', 'stat'].every((key) => print[key] !== undefined);

/** The slot in a packed value: the unit in the upper byte, the tray in the lower. */
function unpack(value: number | null): number | null {
  if (value === null || value === 0xff || value === 0xffff) return null;
  const unit = value >> 8;
  if (unit === EXTERNAL_SPOOL_SLOT || unit === NEW_EXTERNAL_ID) return EXTERNAL_SPOOL_SLOT;
  return unit >= FIRST_AMS_HT ? unit : unit * 4 + (value & 0xff);
}

/** Whether filament has reached the print head: bit 1 of an extruder's `info`, bit 0 of the older `hw_switch_state`. */
const hasFilament = (state: unknown, mask: number): boolean => {
  const bits = asNumber(state);
  return bits === null || (bits & mask) !== 0;
};

/**
 * The slots whose filament is in a print head. A slot can be named without that: while its spool is read, and the
 * external spool after it was taken out. The sensor in the head decides.
 */
function activeSlots(print: Report): number[] {
  const heads = extruders(print);
  if (heads.length)
    return heads
      .filter((head) => hasFilament(head['info'], 0b10))
      .map((head) => unpack(asNumber(head['snow'])))
      .filter((at) => at !== null);
  const tray = asNumber(asObject(print['ams'])?.['tray_now']);
  return tray === null || tray === NEW_EXTERNAL_ID || !hasFilament(print['hw_switch_state'], 1) ? [] : [tray];
}

/** The slot a change of filament is for. */
function nextSlot(print: Report): number | null {
  const heads = extruders(print);
  if (heads.length) return heads.map((head) => unpack(asNumber(head['star']))).find((at) => at !== null) ?? null;
  const tray = asNumber(asObject(print['ams'])?.['tray_tar']);
  return tray === NEW_EXTERNAL_ID ? null : tray;
}

const isTagged = (tray: Report): boolean =>
  ['tag_uid', 'tray_uuid'].some((key) => /[^0]/.test(asText(tray[key], 64) ?? ''));

function remaining(tray: Report): number | null {
  const percent = asNumber(tray['remain']);
  // Only a spool with a tag is measured; the others say -1 or 0.
  return percent !== null && percent >= 0 && percent <= 100 && isTagged(tray) ? percent : null;
}

function drying(tray: Report): MaterialSlot['drying'] {
  const temperature = asNumber(tray['drying_temp']);
  const hours = asNumber(tray['drying_time']);
  return temperature && hours ? { temperature, hours } : null;
}

/** `GFA01` for PLA Matte: Bambu's number of a filament, also of the generic ones. */
function filamentId(tray: Report): string | undefined {
  const id = asText(tray['tray_info_idx'], 20);
  return id && /^\w+$/.test(id) ? id : undefined;
}

const slot = (
  number: number,
  name: string,
  tray: Report,
  loaded: boolean,
  active: readonly number[],
  changer: number | null,
): MaterialSlot => ({
  slot: number,
  name,
  type: loaded ? asText(tray['tray_type'], 30) : null,
  color: loaded ? color(tray['tray_color']) : null,
  loaded,
  active: active.includes(number),
  remainingPercent: loaded ? remaining(tray) : null,
  identified: loaded && isTagged(tray),
  changer,
  drying: loaded ? drying(tray) : null,
  ...(loaded && filamentId(tray) ? { filamentId: filamentId(tray) } : {}),
});

/** The units that are there, with their ids. */
function units(print: Report): { id: number; unit: Report; single: boolean }[] {
  const ams = asObject(print['ams']);
  return list(ams?.['ams']).flatMap((unit) => {
    const id = asNumber(unit['id']);
    // The bit fields number only the units with four trays by their id; an AMS HT has the ids from 128.
    const single = (id ?? 0) >= FIRST_AMS_HT;
    return id === null || (!single && bit(ams?.['ams_exist_bits'], id) === false) ? [] : [{ id, unit, single }];
  });
}

function externalTray(print: Report): Report | null {
  const virtual = list(print['vir_slot']);
  const withId = (id: number) => virtual.find((tray) => asNumber(tray['id']) === id);
  return withId(EXTERNAL_SPOOL_SLOT) ?? withId(NEW_EXTERNAL_ID) ?? asObject(print['vt_tray']) ?? null;
}

/** The number the printer itself gives its spool holder. */
export function externalSpoolId(print: Report): number | null {
  const id = asNumber(externalTray(print)?.['id']);
  return id === EXTERNAL_SPOOL_SLOT || id === NEW_EXTERNAL_ID ? id : null;
}

/** As the printer's own screen names it: `A1` to `D4`, and `HT-A` for a unit with one spool. */
const slotName = (unit: number, tray: number): string =>
  unit >= FIRST_AMS_HT ? `HT-${letter(unit - FIRST_AMS_HT)}` : `${letter(unit)}${tray + 1}`;

const letter = (index: number): string => String.fromCharCode(65 + index);

/** AMS trays (numbered unit * 4 + tray; an AMS HT by its own id) and then the external spool. */
export function materials(print: Report): MaterialSlot[] {
  const ams = asObject(print['ams']);
  const active = activeSlots(print);
  const slots: MaterialSlot[] = [];
  for (const { id, unit, single } of units(print)) {
    for (const tray of list(unit['tray'])) {
      const trayId = asNumber(tray['id']);
      if (trayId === null) continue;
      const number = single ? id : id * 4 + trayId;
      const loaded = (single ? null : bit(ams?.['tray_exist_bits'], number)) ?? Boolean(tray['tray_type']);
      slots.push(slot(number, slotName(id, trayId), tray, loaded, active, id));
    }
  }
  const external = externalTray(print);
  if (external)
    slots.push(slot(EXTERNAL_SPOOL_SLOT, 'External spool', external, Boolean(external['tray_type']), active, null));
  return slots;
}

/** The tray of a slot as the printer reports it. */
export function trayOf(print: Report, wanted: number): Report | null {
  if (wanted === EXTERNAL_SPOOL_SLOT) return externalTray(print);
  for (const { id, unit, single } of units(print))
    for (const tray of list(unit['tray']))
      if ((single ? id : id * 4 + (asNumber(tray['id']) ?? NaN)) === wanted) return tray;
  return null;
}

/** `dry_sf_reason`: why drying cannot begin. */
const POWER_REASONS = [1, 8];
const FILAMENT_REASONS = [3, 10];
/** Drying already runs: shown as such. */
const DRYING_NOW = 6;

function blockedBy(unit: Report): ChangerDrying['blocked'] {
  const reasons = (Array.isArray(unit['dry_sf_reason']) ? unit['dry_sf_reason'] : [])
    .map(asNumber)
    .filter((reason) => reason !== null && reason !== DRYING_NOW) as number[];
  if (!reasons.length) return null;
  if (reasons.some((reason) => POWER_REASONS.includes(reason))) return 'power';
  return reasons.some((reason) => FILAMENT_REASONS.includes(reason)) ? 'filament' : 'other';
}

/** `info` is a hexadecimal string: type in bits 0 to 3, drying in bits 4 to 7. */
function unitInfo(id: number, unit: Report): { type: number; drying: number } {
  const text = asText(unit['info'], 16) ?? '';
  const info = /^[0-9a-f]+$/i.test(text) ? parseInt(text, 16) : 0;
  const type = info & 0xf;
  return { type: type === 0 && id >= FIRST_AMS_HT ? AMS_HT : type, drying: (info >>> 4) & 0xf };
}

/** Checking, drying, cooling and stopping. */
const isDrying = (status: number): boolean => status >= 1 && status <= 4;

const rounded = (value: number | null): number | null => (value ? Math.round(value) : null);

export function changers(print: Report, model: BambuModel): MaterialChanger[] {
  const found = units(print).map(({ id, unit }) => ({ id, unit, ...unitInfo(id, unit) }));
  const nameOf = (type: number) => UNIT_NAMES[type] ?? 'AMS';
  const mayDry = !model.dryingFlag || bit(print['fun2'], 5) === true;
  return found.map(({ id, unit, type, drying: status }, index) => {
    const sameName = found.filter((other) => nameOf(other.type) === nameOf(type));
    const position = found.slice(0, index + 1).filter((other) => nameOf(other.type) === nameOf(type)).length;
    const minutes = asNumber(unit['dry_time']);
    const active = isDrying(status) || (minutes ?? 0) > 0;
    const dries = (type === AMS_2_PRO || type === AMS_HT) && (mayDry || active);
    return {
      id,
      name: sameName.length > 1 ? `${nameOf(type)} ${position}` : nameOf(type),
      // Older units only tell a level from 1 to 5, which is no percentage. An AMS lite is open and measures nothing.
      humidityPercent: type === AMS_LITE ? null : rounded(asNumber(unit['humidity_raw'])),
      temperature: type === AMS_LITE ? null : rounded(asNumber(unit['temp'])),
      drying: dries
        ? {
            active,
            minutesLeft: active && minutes ? minutes : null,
            maxTemperature: type === AMS_HT ? DRY_CELSIUS_HT : DRY_CELSIUS.max,
            blocked: active ? null : blockedBy(unit),
          }
        : null,
    };
  });
}

/** `ams_status`: what is done in the upper byte, the step of it in the lower. */
const CHANGING = 1;
const READING_TAG = 2;
const COLD_PULL = 7;
const STEPS: Record<number, FilamentStep> = {
  2: 'heating',
  3: 'cutting',
  4: 'unloading',
  5: 'loading',
  6: 'loading',
  7: 'purging',
  8: 'working',
  9: 'switching',
  11: 'working',
};

/** The slot whose tag is read: some firmware says so only here and leaves `ams_status` at 0. */
function readingSlot(print: Report): number | null {
  const bits = asObject(print['ams'])?.['tray_reading_bits'];
  return materials(print).find(({ slot, changer }) => changer !== null && bit(bits, slot) === true)?.slot ?? null;
}

function operation(print: Report): FilamentOperation | null {
  const status = asNumber(print['ams_status']) ?? 0;
  const main = (status >> 8) & 0xff;
  const reading = readingSlot(print);
  if (main === READING_TAG) return { step: 'reading', slot: reading };
  if (main === COLD_PULL) return { step: 'working', slot: null };
  const step = main === CHANGING ? STEPS[status & 0xff] : undefined;
  if (step) return { step, slot: nextSlot(print) };
  return reading === null ? null : { step: 'reading', slot: reading };
}

function problem(print: Report, errorText?: ErrorText): FilamentProblem | null {
  const error = asNumber(print['print_error']);
  if (!error || !isAboutFilament(error)) return null;
  const paused = asText(print['gcode_state'])?.toUpperCase() === 'PAUSE';
  if (!paused && !((asNumber(print['ams_status']) ?? 0) >> 8)) return null;
  const { text, url } = printFault(error, 'serious', errorText);
  return { code: 'waiting', text, url, advice: adviceFor(error), answers: answersTo(error, paused) };
}

export function filamentState(print: Report, model: BambuModel, errorText?: ErrorText): FilamentState {
  const waiting = problem(print, errorText);
  // An operation that waits for somebody is not running.
  return { operation: waiting ? null : operation(print), changers: changers(print, model), problem: waiting };
}
