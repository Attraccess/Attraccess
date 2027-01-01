// The profiles offered for one nozzle: those that come with OrcaSlicer and the imported ones that fit it.
import type { MachineOptions, ProfileValues } from '@attraccess/slicer-contract';
import type { OfferedFilament } from '../../shared/slicer/materials';
import { BED_TEMPERATURE_KEYS, SLICE_OPTIONS } from '../../shared/slicer/options';
import { importedKey, isImportedKey, type OfferedProcess, type ProfileRef } from '../../shared/slicer/types';
import { PrinterFailure } from '../control/failure';
import type { SlicerProfileRow } from '../storage';
import { defaultsOf, first, list, materialProfileOf, number } from './profile-values';

/** An offered profile with what the sidecar has to be told to use it. */
export type ListedProcess = OfferedProcess & { ref: ProfileRef; towerWidth: number };
export type ListedFilament = OfferedFilament & { ref: ProfileRef };

/** What OrcaSlicer's own profiles for one printer profile say. */
export interface BuiltinProfiles {
  processes: ListedProcess[];
  filaments: ListedFilament[];
}

/** What the slicer made of an imported process or filament. */
export interface ProfileInfo {
  /** Names of the printer profiles it is for; empty: any. */
  printers: string[];
  values: ProfileValues;
}

/** Somebody chose a filament that is not offered any more. */
export const filamentGone = (key: string): PrinterFailure =>
  isImportedKey(key)
    ? new PrinterFailure('filament_gone_imported')
    : new PrinterFailure('filament_gone', { name: key });

const TOWER_WIDTH = 35;

const PROCESS_KEYS = [
  'layer_height',
  'prime_tower_width',
  ...SLICE_OPTIONS.flatMap((option) => (option.target === 'process' ? [option.key] : [])),
];
const FILAMENT_KEYS = [
  'filament_type',
  'nozzle_temperature_range_high',
  ...Object.values(BED_TEMPERATURE_KEYS).flatMap((key) => [key, `${key}_initial_layer`]),
  ...SLICE_OPTIONS.flatMap((option) => (option.target === 'filament' ? [option.key] : [])),
];
/** The profile values the plugin reads; the rest of a profile stays with the slicer. */
export const READ_KEYS: readonly string[] = [...new Set([...PROCESS_KEYS, ...FILAMENT_KEYS])];

/** `Bambu PLA Matte @BBL H2S` is the same filament on every nozzle and printer. */
export const filamentName = (profile: string): string => profile.replace(/\s*@.*$/, '') || profile;

const processOf = (key: string, name: string, ref: ProfileRef, values: ProfileValues): ListedProcess => ({
  key,
  name,
  ref,
  layerHeight: number(values['layer_height']),
  defaults: defaultsOf(values, 'process'),
  towerWidth: Math.max(TOWER_WIDTH, number(values['prime_tower_width']) ?? 0),
});

const filamentOf = (
  key: string,
  name: string,
  ref: ProfileRef,
  values: ProfileValues,
  filamentId: string | null,
): ListedFilament => ({
  key,
  name,
  ref,
  type: first(values['filament_type']),
  filamentId,
  ...materialProfileOf(values),
});

export function builtinProfiles(vendor: string, options: MachineOptions): BuiltinProfiles {
  const builtin = (name: string): ProfileRef => ({ source: 'builtin', vendor, name });
  const taken = new Set<string>();
  return {
    processes: options.processes.map(({ name, values = {} }) => processOf(name, name, builtin(name), values)),
    filaments: options.filaments.map(({ name, type, filamentId, values = {} }) => {
      const short = filamentName(name);
      const key = taken.has(short) ? name : short;
      taken.add(key);
      return { ...filamentOf(key, key, builtin(name), values, filamentId ?? null), type };
    }),
  };
}

export const infoOf = (values: ProfileValues): ProfileInfo => ({
  printers: list(values['compatible_printers']),
  values: Object.fromEntries(
    [...READ_KEYS, 'filament_id'].flatMap((key) => (values[key] === undefined ? [] : [[key, values[key]]])),
  ),
});

/** The imported profiles of one kind that fit a printer profile known by `names`; what is unknown is left out. */
function fittingRows(rows: readonly SlicerProfileRow[], kind: 'process' | 'filament', names: readonly string[]) {
  return rows.flatMap((row) => {
    const info = row.info as ProfileInfo | null;
    if (row.kind !== kind || !info) return [];
    if (info.printers.length > 0 && !names.some((name) => info.printers.includes(name))) return [];
    return [{ key: importedKey(row.id), name: row.name, ref: { source: 'imported' as const, id: row.id }, info }];
  });
}

/** `system`: the built-in printer profile, or the one an own profile inherits from; `own`: that of the own one. */
export function importedProfiles(
  rows: readonly SlicerProfileRow[],
  { system, own }: { system: string; own: string },
): BuiltinProfiles {
  return {
    // OrcaSlicer checks the process against the printer the own one inherits from.
    processes: fittingRows(rows, 'process', [system]).map(({ key, name, ref, info }) =>
      processOf(key, name, ref, info.values),
    ),
    filaments: fittingRows(rows, 'filament', [system, own]).map(({ key, name, ref, info }) =>
      filamentOf(key, name, ref, info.values, first(info.values['filament_id'])),
    ),
  };
}
