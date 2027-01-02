// Turns Klipper's printer objects into the plugin's snapshot.
import {
  EMPTY_TEMPERATURES,
  sameText,
  type Capability,
  type PrinterFault,
  type PrinterSnapshot,
  type PrinterState,
} from '../contract';
import { asNumber, asText, baseName, clampPercent } from '../shared/values';
import type { GcodeMetadata, Klippy, LightSource, ObjectStatus, PowerDevice } from './api-types';

const TERMINAL: (PrinterState | null)[] = ['finished', 'cancelled', 'failed'];

export interface StatusInput {
  klippy: Klippy;
  objects: ObjectStatus;
  /** Metadata of the file named in `print_stats`; null while unknown. */
  metadata: GcodeMetadata | null;
  previous: PrinterSnapshot;
  capabilities: ReadonlySet<Capability>;
  light: LightSource | null;
  powerDevices: PowerDevice[];
  handling: Pick<PrinterSnapshot, 'materials' | 'filament' | 'homed' | 'maxTemperatures'>;
}

/** What Klipper says when the printer's own board does not answer, usually because it has no power. */
const BOARD_AWAY =
  /lost communication with mcu|unable to (connect|open)|timeout on connect|serial connection closed|timeout with mcu/i;

/** Klipper is not running (yet), or it runs without a printer: nothing it still says is about a job. */
export const printerAway = ({ state, message }: Klippy): boolean =>
  state === 'disconnected' || state === 'startup' || (state !== 'ready' && BOARD_AWAY.test(message ?? ''));

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;

/** Grams of the filament used so far, converted with the sliced file's length and weight. */
export function measuredGrams(usedMm: number | null, metadata: GcodeMetadata | null): number | null {
  const totalMm = asNumber(metadata?.filament_total);
  const totalGrams = asNumber(metadata?.filament_weight_total);
  if (usedMm === null || totalMm === null || totalMm <= 0 || totalGrams === null || totalGrams <= 0) return null;
  return round((usedMm / totalMm) * totalGrams);
}

function stateOf(input: StatusInput): PrinterState | null {
  const { klippy, objects, previous } = input;
  if (klippy.state !== 'ready') return 'error';
  const stats = objects.print_stats;
  switch (stats?.state) {
    case 'printing': {
      const started = (asNumber(stats.print_duration) ?? 0) > 0 || (asNumber(stats.filament_used) ?? 0) > 0;
      return started ? 'printing' : 'preparing';
    }
    case 'paused':
      return 'paused';
    case 'complete':
      return 'finished';
    case 'cancelled':
      return 'cancelled';
    case 'error':
      return 'failed';
    case 'standby':
      // A cleared result stays visible until the next job starts.
      return TERMINAL.includes(previous.state) ? previous.state : 'idle';
    default:
      return previous.state;
  }
}

function faultsOf(input: StatusInput, state: PrinterState | null): PrinterFault[] {
  const { klippy, objects } = input;
  if (klippy.state !== 'ready') {
    const text = klippy.message?.split('\n')[0].trim() || `Klipper is ${klippy.state}`;
    return [{ code: `klippy.${klippy.state}`, severity: 'serious', text: sameText(text.slice(0, 200)) }];
  }
  const message = asText(objects.print_stats?.message);
  // Why the print failed; only Klipper itself being down blocks the machine.
  if (state === 'failed' && message) return [{ code: 'print.failed', severity: 'warning', text: sameText(message) }];
  return [];
}

function lightOf(input: StatusInput): boolean | null {
  const { light, objects, powerDevices } = input;
  if (!light) return null;
  if (light.kind === 'pin') {
    const value = asNumber(objects[`output_pin ${light.name}`]?.value);
    return value === null ? null : value > 0;
  }
  const status = powerDevices.find((device) => device.device === light.name)?.status;
  return status === 'on' ? true : status === 'off' ? false : null;
}

function chamberOf(objects: ObjectStatus): number | null {
  const name = Object.keys(objects).find((key) =>
    /^(temperature_sensor|heater_generic|temperature_fan) .*chamber/i.test(key),
  );
  return name ? asNumber(objects[name]?.temperature) : null;
}

export function buildSnapshot(input: StatusInput): PrinterSnapshot {
  const { objects, metadata } = input;
  const state = stateOf(input);
  const stats = objects.print_stats ?? {};
  const fileName = asText(stats.filename, 400);
  const info = (stats.info ?? {}) as Record<string, unknown>;
  const elapsed = asNumber(stats.print_duration);
  const share = asNumber(objects.display_status?.progress) ?? asNumber(objects.virtual_sdcard?.progress);
  const progress = state === 'finished' ? 100 : clampPercent(share === null ? null : share * 100);
  const estimate = asNumber(metadata?.estimated_time);
  const running = state === 'printing' || state === 'paused';
  let remaining: number | null = null;
  if (running && elapsed !== null) {
    if (estimate !== null && estimate > elapsed) remaining = estimate - elapsed;
    else if (share !== null && share > 0.01 && share < 1) remaining = (elapsed * (1 - share)) / share;
  }
  const extruder = objects[asText(objects.toolhead?.extruder, 40) ?? 'extruder'] ?? objects.extruder;
  const active = state !== null && state !== 'idle';
  return {
    online: true,
    state,
    progress: fileName && active ? progress : null,
    remainingSeconds: remaining === null ? null : Math.round(remaining),
    elapsedSeconds: fileName && active && elapsed !== null ? Math.round(elapsed) : null,
    layer: asNumber(info.current_layer),
    totalLayers: asNumber(info.total_layer),
    job: fileName ? { id: null, fileName: baseName(fileName), filePath: fileName } : null,
    temperatures: {
      ...EMPTY_TEMPERATURES,
      nozzle: asNumber(extruder?.temperature),
      nozzleTarget: asNumber(extruder?.target),
      bed: asNumber(objects.heater_bed?.temperature),
      bedTarget: asNumber(objects.heater_bed?.target),
      chamber: chamberOf(objects),
    },
    light: lightOf(input),
    ...input.handling,
    // Klipper does not say which part moves.
    bedAxis: null,
    measuredGrams: fileName && active ? measuredGrams(asNumber(stats.filament_used), metadata) : null,
    faults: faultsOf(input, state),
    controllable: true,
    capabilities: input.capabilities,
    diagnostics: { 'moonraker.klippy': input.klippy.state },
  };
}
