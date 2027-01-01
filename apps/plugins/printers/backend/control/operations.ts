// What may be asked of a printer by hand, and when. The pages and the reader hide what is refused here, but this is
// the place that decides.
import { isFree } from '../../shared/machine/canHandle';
import { COLOR_PATTERN, filamentOf } from '../../shared/filament/filaments';
import {
  DRY_CELSIUS,
  DRY_HOURS,
  EXTRUDE_LENGTHS,
  heatRange,
  mayHeat,
  MIN_EXTRUDE_CELSIUS,
  stepsOf,
} from '../../shared/filament/limits';
import {
  EXTERNAL_SPOOL_SLOT,
  type Capability,
  type HandlingCommand,
  type MaterialSlot,
  type PrinterSnapshot,
} from '../drivers/contract';
import type { DeviceText } from '@attraccess/plugins-backend-sdk';
import { failureText, PrinterFailure } from './failure';

export type Operation = HandlingCommand;

const NEEDS: Record<Exclude<Operation['type'], 'temperature'>, Capability> = {
  load: 'load',
  unload: 'load',
  slot: 'slot-settings',
  rfid: 'rfid',
  dry: 'drying',
  'dry-stop': 'drying',
  retry: 'filament-retry',
  done: 'filament-retry',
  abort: 'filament-retry',
  extrude: 'extrude',
  home: 'move',
  move: 'move',
};

const capabilityOf = (operation: Operation): Capability =>
  operation.type === 'temperature' ? `${operation.heater}-heat` : NEEDS[operation.type];

/** The print stands on the bed: the head must not move across it. */
const NOT_WHILE_PAUSED: readonly Operation['type'][] = ['home', 'move', 'dry'];

/** Whether filament, movement and heat may be offered at all in this state. */
export const mayHandle = (snapshot: Pick<PrinterSnapshot, 'state'>): boolean =>
  snapshot.state === 'paused' || isFree(snapshot);

function checkState({ state }: PrinterSnapshot, operation: Operation): void {
  // Drying goes on beside a print, and can be stopped whatever the printer does.
  if (isFree({ state }) || operation.type === 'dry-stop') return;
  if (state === 'error') throw new PrinterFailure('printer_error');
  if (state !== 'paused') throw new PrinterFailure('busy');
  if (NOT_WHILE_PAUSED.includes(operation.type)) throw new PrinterFailure('not_while_paused');
}

function checkBusy({ filament }: PrinterSnapshot, operation: Operation): void {
  if (operation.type === 'dry-stop') return;
  // The printer sets the nozzle itself during a change of filament, and ignores what others tell it.
  if (filament.operation) throw new PrinterFailure('filament_running');
  // A change that waits for an answer is not over: the printer would ignore anything else.
  const answers: readonly string[] = filament.problem?.answers ?? [];
  if (answers.includes(operation.type)) return;
  if (answers.includes('abort')) throw new PrinterFailure('filament_waiting');
  if (operation.type === 'temperature') return;
  if (filament.changers.some((changer) => changer.drying?.active)) throw new PrinterFailure('drying_running');
}

function slotOf(snapshot: PrinterSnapshot, number: number): MaterialSlot {
  const slot = snapshot.materials.find((item) => item.slot === number);
  if (!slot) throw new PrinterFailure('slot_missing');
  return slot;
}

const isExternal = (slot: MaterialSlot): boolean => slot.slot === EXTERNAL_SPOOL_SLOT;

function checkLoad(snapshot: PrinterSnapshot, number: number | null): void {
  if (number === null) {
    if (snapshot.materials.length) throw new PrinterFailure('slot_missing');
    return;
  }
  const slot = slotOf(snapshot, number);
  if (slot.active) throw new PrinterFailure('slot_active');
  // The printer does not see whether somebody put a spool on the holder.
  if (!slot.loaded && !isExternal(slot)) throw new PrinterFailure('slot_empty');
  // A changer cannot pull back what was fed by hand, nor the other way round.
  if (snapshot.materials.some((other) => other.active && isExternal(other) !== isExternal(slot)))
    throw new PrinterFailure('unload_first');
}

function checkSlotSettings(snapshot: PrinterSnapshot, operation: Extract<Operation, { type: 'slot' }>): void {
  const slot = slotOf(snapshot, operation.slot);
  if (slot.identified) throw new PrinterFailure('spool_identified');
  // An AMS forgets what is said about an empty slot.
  if (!slot.loaded && typeof slot.changer === 'number') throw new PrinterFailure('slot_empty');
  if (!filamentOf(operation.material)) throw new PrinterFailure('material_unknown');
  if (!COLOR_PATTERN.test(operation.color)) throw new PrinterFailure('color_invalid');
}

const isWhole = (value: number, min: number, max: number): boolean =>
  Number.isInteger(value) && value >= min && value <= max;

function dryingOf(snapshot: PrinterSnapshot, id: number) {
  const drying = snapshot.filament.changers.find((changer) => changer.id === id)?.drying;
  if (!drying) throw new PrinterFailure('not_supported');
  return drying;
}

/** Why drying cannot begin, by what the changer says about it. */
export const DRYING_BLOCKED = {
  power: 'drying_no_power',
  filament: 'drying_filament_out',
  other: 'drying_blocked',
} as const;

function checkDry(snapshot: PrinterSnapshot, operation: Extract<Operation, { type: 'dry' }>): void {
  const { blocked, maxTemperature: max } = dryingOf(snapshot, operation.changer);
  if (!isWhole(operation.temperature, DRY_CELSIUS.min, max))
    throw new PrinterFailure('temperature_range', { min: DRY_CELSIUS.min, max });
  if (!isWhole(operation.hours, DRY_HOURS.min, DRY_HOURS.max))
    throw new PrinterFailure('drying_hours', { min: DRY_HOURS.min, max: DRY_HOURS.max });
  if (blocked) throw new PrinterFailure(DRYING_BLOCKED[blocked]);
}

function checkDetails(snapshot: PrinterSnapshot, operation: Operation): void {
  switch (operation.type) {
    case 'load':
      return checkLoad(snapshot, operation.slot);
    case 'unload':
      if (snapshot.materials.length && !snapshot.materials.some((slot) => slot.active))
        throw new PrinterFailure('nothing_loaded');
      return;
    case 'slot':
      return checkSlotSettings(snapshot, operation);
    case 'rfid': {
      const slot = slotOf(snapshot, operation.slot);
      if (isExternal(slot)) throw new PrinterFailure('not_supported');
      if (!slot.loaded) throw new PrinterFailure('slot_empty');
      return;
    }
    case 'dry':
      return checkDry(snapshot, operation);
    case 'dry-stop':
      if (!dryingOf(snapshot, operation.changer).active) throw new PrinterFailure('not_drying');
      return;
    case 'retry':
    case 'done':
    case 'abort':
      if (!snapshot.filament.problem?.answers.includes(operation.type)) throw new PrinterFailure('no_filament_problem');
      return;
    case 'extrude':
      if (!(EXTRUDE_LENGTHS as readonly number[]).includes(Math.abs(operation.millimetres)))
        throw new PrinterFailure('distance_invalid');
      if ((snapshot.temperatures.nozzle ?? 0) < MIN_EXTRUDE_CELSIUS)
        throw new PrinterFailure('nozzle_cold', { min: MIN_EXTRUDE_CELSIUS });
      return;
    case 'home':
      return;
    case 'move':
      if (
        !['x', 'y', 'z'].includes(operation.axis) ||
        !stepsOf(operation.axis).includes(Math.abs(operation.millimetres))
      )
        throw new PrinterFailure('distance_invalid');
      if (snapshot.homed === false) throw new PrinterFailure('not_homed');
      return;
    case 'temperature': {
      const reported = snapshot.maxTemperatures[operation.heater];
      if (!mayHeat(operation.heater, operation.celsius, reported))
        throw new PrinterFailure('heat_range', heatRange(operation.heater, reported));
    }
  }
}

/** Throws the reason when the printer must not do this now. */
export function checkOperation(snapshot: PrinterSnapshot, operation: Operation): void {
  if (!snapshot.capabilities.has(capabilityOf(operation))) throw new PrinterFailure('not_supported');
  checkState(snapshot, operation);
  checkBusy(snapshot, operation);
  checkDetails(snapshot, operation);
}

/** Why the printer must not do this now; null when it may. */
export function refusalOf(snapshot: PrinterSnapshot, operation: Operation): DeviceText | null {
  try {
    checkOperation(snapshot, operation);
    return null;
  } catch (error) {
    if (error instanceof PrinterFailure) return failureText(error.code, error.values);
    throw error;
  }
}

export const isPossible = (snapshot: PrinterSnapshot, operation: Operation): boolean =>
  refusalOf(snapshot, operation) === null;

/** What the audit log says about it. */
export function auditOf(operation: Operation) {
  switch (operation.type) {
    case 'load':
      return { action: 'filament_loaded', detail: { slot: operation.slot ?? undefined } } as const;
    case 'unload':
      return { action: 'filament_unloaded', detail: {} } as const;
    case 'slot':
      return {
        action: 'slot_changed',
        detail: { slot: operation.slot, material: operation.material, color: operation.color },
      } as const;
    case 'rfid':
      return { action: 'spool_read', detail: { slot: operation.slot } } as const;
    case 'dry':
      return {
        action: 'drying_started',
        detail: { changer: operation.changer, celsius: operation.temperature, hours: operation.hours },
      } as const;
    case 'dry-stop':
      return { action: 'drying_stopped', detail: { changer: operation.changer } } as const;
    case 'retry':
    case 'done':
      return { action: 'filament_continued', detail: { answer: operation.type } } as const;
    case 'abort':
      return { action: 'filament_cancelled', detail: {} } as const;
    case 'extrude':
      return { action: 'extruded', detail: { millimetres: operation.millimetres } } as const;
    case 'home':
      return { action: 'homed', detail: {} } as const;
    case 'move':
      return { action: 'moved', detail: { axis: operation.axis, millimetres: operation.millimetres } } as const;
    case 'temperature':
      return { action: 'temperature_set', detail: { heater: operation.heater, celsius: operation.celsius } } as const;
  }
}
