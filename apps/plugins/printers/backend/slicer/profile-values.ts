// Reads what the plugin needs out of the values of OrcaSlicer profiles.
import type { ProfileKind, ProfileValues } from '@attraccess/slicer-contract';
import type { MaterialProfile } from '../../shared/slicer/materials';
import {
  BED_TEMPERATURE_KEYS,
  NO_LIMITS,
  SLICE_OPTIONS,
  type PlateType,
  type PrinterLimits,
} from '../../shared/slicer/options';
import type { BuildVolume } from '../../shared/slicer/types';
import { PrinterFailure } from '../control/failure';

/** No printer is larger; in mm. */
const MAX_BED = 5000;
const MIN_BED = 10;

export const first = (value: ProfileValues[string] | undefined): string | null =>
  (Array.isArray(value) ? value[0] : value) ?? null;

export const number = (value: ProfileValues[string] | undefined): number | null => {
  const parsed = Number.parseFloat(first(value) ?? '');
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

/** `180x0` entries, or one string `0x0,180x0,…`. */
export function points(value: ProfileValues[string] | undefined): [number, number][] {
  const entries = (Array.isArray(value) ? value : String(value ?? '').split(',')).filter(Boolean);
  return entries
    .map((entry) => entry.split('x').map(Number) as [number, number])
    .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
}

export function volumeOf(machine: ProfileValues): BuildVolume {
  const bed = points(machine['printable_area']);
  const height = number(machine['printable_height']);
  const span = (values: number[]) => Math.max(...values) - Math.min(...values);
  if (
    bed.length < 3 ||
    !height ||
    height > MAX_BED ||
    bed.flat().some((value) => Math.abs(value) > MAX_BED) ||
    span(bed.map(([x]) => x)) < MIN_BED ||
    span(bed.map(([, y]) => y)) < MIN_BED
  )
    throw new PrinterFailure('profile_bed_invalid');
  const excluded = points(machine['bed_exclude_area']);
  return { bed, height, excluded: excluded.length > 2 ? [excluded] : [] };
}

/** The values "More options" shows as the profile's own, by option key. */
export function defaultsOf(profile: ProfileValues, target: 'process' | 'filament'): Record<string, string> {
  const result: Record<string, string> = {};
  for (const option of SLICE_OPTIONS) {
    const value = option.target === target ? first(profile[option.key]) : null;
    if (value !== null) result[option.key] = value.replace(/%$/, '');
  }
  return result;
}

/** What one material's filament profile says about temperatures and the other settings. */
export function materialProfileOf(filament: ProfileValues): MaterialProfile {
  const bed: MaterialProfile['bed'] = {};
  for (const [plate, key] of Object.entries(BED_TEMPERATURE_KEYS)) {
    // The first layer's temperature is what the printer is told first.
    const values = [filament[`${key}_initial_layer`], filament[key]]
      .map((value) => Number.parseFloat(first(value) ?? ''))
      .filter(Number.isFinite);
    if (values.length) bed[plate as PlateType] = values.includes(0) ? 0 : values[0];
  }
  return {
    defaults: defaultsOf(filament, 'filament'),
    bed,
    maxNozzleTemperature: number(filament['nozzle_temperature_range_high']),
  };
}

export const list = (value: ProfileValues[string] | undefined): string[] =>
  Array.isArray(value) ? value : value ? [value] : [];

/** Printers with two nozzles or more need a nozzle per colour, which the slices made here do not choose. */
export function requireOneNozzle(machine: ProfileValues): void {
  const perExtruder = list(machine['extruder_max_nozzle_count']).map(Number);
  if (list(machine['nozzle_diameter']).length > 1 || perExtruder.some((count) => count > 1))
    throw new PrinterFailure('profile_nozzles', { name: first(machine['name']) ?? '' });
}

/** The limits a printer profile sets; the materials of a slice add theirs. */
export const limitsOfMachine = (machine: ProfileValues): PrinterLimits => ({
  ...NO_LIMITS,
  minLayerHeight: number(machine['min_layer_height']),
  maxLayerHeight: number(machine['max_layer_height']),
  maxSpeed: number(machine['machine_max_speed_x']),
  maxBedTemperature: 120,
});

/** The kind of an exported OrcaSlicer profile, or null when it is none. */
export function kindOf(profile: Record<string, unknown>): ProfileKind | null {
  const has = (...keys: string[]) => keys.some((key) => key in profile);
  if (profile['type'] === 'machine' || profile['type'] === 'process' || profile['type'] === 'filament')
    return profile['type'];
  if (has('printer_settings_id', 'printable_area', 'printer_model', 'nozzle_diameter')) return 'machine';
  if (has('filament_settings_id', 'filament_type', 'nozzle_temperature')) return 'filament';
  if (has('print_settings_id', 'layer_height', 'wall_loops', 'sparse_infill_density')) return 'process';
  return null;
}
