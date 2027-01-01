// The requests for filament, movement and temperatures. Everything in them was checked: numbers, and names from a list.
import { filamentOf } from '../../../shared/filament/filaments';
import { HEAT_LIMITS } from '../../../shared/filament/limits';
import { EXTERNAL_SPOOL_SLOT, type HandlingCommand, PrinterError } from '../contract';
import { asNumber, asText } from '../shared/values';
import type { Request } from './commands';
import { countsExternalAs255, externalSpoolId, FIRST_AMS_HT, trayOf } from './filament';
import { bit, highestNozzle, nozzleDiameter, type Report } from './report';

const DEFAULT_CELSIUS = 210;

const request = (body: Request['body']): Request => ({ group: 'print', body });
const gcode = (...lines: string[]): Request =>
  request({ command: 'gcode_line', param: lines.map((line) => `${line}\n`).join('') });

/** Unit and tray of a slot of an AMS. */
const placeOf = (slot: number) =>
  slot >= FIRST_AMS_HT ? { ams_id: slot, slot_id: 0 } : { ams_id: Math.floor(slot / 4), slot_id: slot % 4 };

/** The middle of the range the printer knows for the spool, as far as the nozzle gets that hot. */
function celsiusOf(print: Report, slot: number | null): number {
  const tray = slot === null ? null : trayOf(print, slot);
  const known = filamentOf(asText(tray?.['tray_type'], 30) ?? '');
  const min = asNumber(tray?.['nozzle_temp_min']) || known?.minNozzle;
  const max = asNumber(tray?.['nozzle_temp_max']) || known?.maxNozzle;
  const wanted = min && max ? Math.round((min + max) / 2) : DEFAULT_CELSIUS;
  return Math.min(wanted, highestNozzle(print) ?? HEAT_LIMITS.nozzle.max);
}

const externalUnit = (print: Report): number => (countsExternalAs255(print) ? 255 : EXTERNAL_SPOOL_SLOT);

function load(print: Report, slot: number, active: number | null): Request {
  const external = slot === EXTERNAL_SPOOL_SLOT;
  const unit = externalUnit(print);
  // With slot 0, an A1 mini waits for slot 1 of an AMS it does not have, whatever the target is.
  const holder = { ams_id: 255, slot_id: unit === EXTERNAL_SPOOL_SLOT ? EXTERNAL_SPOOL_SLOT : 0 };
  return request({
    command: 'ams_change_filament',
    ...(external ? holder : placeOf(slot)),
    target: external ? unit : slot,
    curr_temp: celsiusOf(print, active ?? slot),
    tar_temp: celsiusOf(print, slot),
  });
}

function unload(print: Report, active: number | null): Request {
  const external = active === null || active === EXTERNAL_SPOOL_SLOT;
  return request({
    command: 'ams_change_filament',
    ams_id: external ? externalUnit(print) : placeOf(active).ams_id,
    slot_id: 255,
    target: 255,
    curr_temp: celsiusOf(print, active),
    tar_temp: celsiusOf(print, active),
  });
}

function setSlot(command: Extract<HandlingCommand, { type: 'slot' }>): Request {
  const filament = filamentOf(command.material);
  if (!filament) throw new PrinterError('invalid', 'unknown material');
  const place =
    command.slot === EXTERNAL_SPOOL_SLOT
      ? { ams_id: 255, slot_id: 0, tray_id: EXTERNAL_SPOOL_SLOT }
      : { ...placeOf(command.slot), tray_id: placeOf(command.slot).slot_id };
  return request({
    command: 'ams_filament_setting',
    ...place,
    tray_info_idx: filament.bambuId,
    setting_id: '',
    tray_color: `${command.color.slice(1).toUpperCase()}FF`,
    nozzle_temp_min: filament.minNozzle,
    nozzle_temp_max: filament.maxNozzle,
    tray_type: filament.name,
  });
}

/**
 * A slot keeps the pressure calibration of the filament it had before; this goes back to the usual one. Null for
 * firmware that stores no calibrations, or when the printer does not say which nozzle it has.
 */
export function calibrationReset(slot: number, material: string, print: Report): Request | null {
  const diameter = nozzleDiameter(print);
  if ((asNumber(print['cali_version']) ?? -1) < 0 || diameter === null) return null;
  const holder = externalSpoolId(print) ?? EXTERNAL_SPOOL_SLOT;
  const place = slot === EXTERNAL_SPOOL_SLOT ? { ams_id: holder, slot_id: 0 } : placeOf(slot);
  return request({
    command: 'extrusion_cali_sel',
    ...place,
    tray_id: slot === EXTERNAL_SPOOL_SLOT ? holder : slot,
    cali_idx: -1,
    filament_id: filamentOf(material)?.bambuId ?? '',
    nozzle_diameter: String(diameter),
  });
}

const dry = (changer: number, celsius: number, hours: number, on: boolean): Request =>
  request({
    command: 'ams_filament_drying',
    ams_id: changer,
    temp: celsius,
    // The printer ignores the command with less.
    cooling_temp: 45,
    duration: hours,
    humidity: 0,
    mode: on ? 1 : 0,
    rotate_tray: false,
    filament: '',
    close_power_conflict: false,
  });

/** Bits of `print.fun`. */
const CAN_HOME = 32;
const CAN_MOVE = 38;
const CAN_HEAT_BED = 39;

/** `xyz_ctrl` knows steps of 1 and 10 mm; the G-code does the same with the end stops switched on. */
function move(print: Report, axis: string, millimetres: number): Request {
  const name = axis.toUpperCase();
  const distance = Math.abs(millimetres);
  if (bit(print['fun'], CAN_MOVE) && (distance === 1 || distance === 10))
    return request({ command: 'xyz_ctrl', axis: name, dir: Math.sign(millimetres), mode: distance === 10 ? 1 : 0 });
  return gcode(
    'M211 S',
    'M211 X1 Y1 Z1',
    'M1002 push_ref_mode',
    'G91',
    `G1 ${name}${millimetres.toFixed(1)} F${axis === 'z' ? 900 : 3000}`,
    'M1002 pop_ref_mode',
    'M211 R',
  );
}

function heat(print: Report, heater: 'nozzle' | 'bed', celsius: number): Request {
  if (heater === 'nozzle') return gcode(`M104 S${celsius}`);
  return bit(print['fun'], CAN_HEAT_BED)
    ? request({ command: 'set_bed_temp', temp: celsius })
    : gcode(`M140 S${celsius}`);
}

/** `active` is the slot whose filament is in the print head. */
export function handlingRequest(command: HandlingCommand, print: Report, active: number | null): Request {
  switch (command.type) {
    case 'load':
      return load(print, command.slot ?? EXTERNAL_SPOOL_SLOT, active);
    case 'unload':
      return unload(print, active);
    case 'slot':
      return setSlot(command);
    case 'rfid':
      return request({ command: 'ams_get_rfid', ...placeOf(command.slot) });
    case 'dry':
      return dry(command.changer, command.temperature, command.hours, true);
    case 'dry-stop':
      return dry(command.changer, 0, 0, false);
    case 'retry':
      return request({ command: 'ams_control', param: 'resume' });
    case 'done':
      return request({ command: 'ams_control', param: 'done' });
    case 'abort':
      return request({ command: 'ams_control', param: 'abort' });
    case 'extrude':
      return gcode('M83', `G0 E${command.millimetres.toFixed(1)} F900`);
    case 'home':
      return bit(print['fun'], CAN_HOME) ? request({ command: 'back_to_center' }) : gcode('G28');
    case 'move':
      return move(print, command.axis, command.millimetres);
    case 'temperature':
      return heat(print, command.heater, command.celsius);
  }
}
