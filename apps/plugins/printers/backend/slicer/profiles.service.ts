// Slicing settings of the printers and the imported OrcaSlicer profiles.
import { Inject, Injectable } from '@nestjs/common';
import type { MachineProfileInfo, ProfileKind, ProfileSelection, ProfileValues } from '@attraccess/slicer-contract';
import { MAX_MATERIALS, MAX_PROFILE_BYTES } from '../../shared/slicer/limits';
import type { MaterialProfile } from '../../shared/slicer/materials';
import {
  BED_TEMPERATURE_KEYS,
  NO_LIMITS,
  PLATE_TYPES,
  SLICE_OPTIONS,
  type PlateType,
  type PrinterLimits,
} from '../../shared/slicer/options';
import {
  QUALITIES,
  type BuildVolume,
  type ProfileRef,
  type Quality,
  type SlicingSetup,
} from '../../shared/slicer/types';
import { PrinterFailure } from '../control/failure';
import { PrinterStore } from '../printers/store';
import type { PrinterRow, PrinterSlicingRow, SlicerProfileRow } from '../storage';
import { SlicerClient, SlicerError } from './client';

/** No printer is larger; in mm. */
const MAX_BED = 5000;
const MIN_BED = 10;

/** What a printer's profiles say; kept so the editor works while the slicer is unreachable. */
export interface MachineCache {
  volume: BuildVolume;
  nozzle: number;
  limits: PrinterLimits;
  layerHeights: Record<Quality, number | null>;
  /** Option values of the process profiles, per quality. */
  defaults: Record<Quality, Record<string, string>>;
  materialTypes: Record<string, string | null>;
  /** By material name. */
  filaments?: Record<string, MaterialProfile>;
  towerWidth: number;
}

export interface SlicingInput {
  membersMaySlice?: boolean;
  membersAdvanced?: boolean;
  setup?: SlicingSetup | null;
}

const first = (value: ProfileValues[string] | undefined): string | null =>
  (Array.isArray(value) ? value[0] : value) ?? null;

const number = (value: ProfileValues[string] | undefined): number | null => {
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

const list = (value: ProfileValues[string] | undefined): string[] =>
  Array.isArray(value) ? value : value ? [value] : [];

/** Printers with two nozzles or more need a nozzle per colour, which the slices made here do not choose. */
function requireOneNozzle(machine: ProfileValues): void {
  const perExtruder = list(machine['extruder_max_nozzle_count']).map(Number);
  if (list(machine['nozzle_diameter']).length > 1 || perExtruder.some((count) => count > 1))
    throw new PrinterFailure('profile_nozzles', { name: first(machine['name']) ?? '' });
}

/** A profile names the printers it is for; without a list it fits any. */
function requireFits(profile: ProfileValues, printers: readonly string[]): void {
  const named = list(profile['compatible_printers']);
  if (named.length > 0 && !printers.some((printer) => named.includes(printer)))
    throw new PrinterFailure('profile_incompatible', { name: first(profile['name']) ?? '' });
}

const isRef = (value: unknown): value is ProfileRef => {
  const ref = value as ProfileRef | null;
  if (ref?.source === 'imported') return Number.isInteger(ref.id);
  return ref?.source === 'builtin' && typeof ref.vendor === 'string' && typeof ref.name === 'string';
};

/** The setup with only its known fields, or a refusal. */
export function checkedSetup(setup: SlicingSetup): SlicingSetup {
  const invalid = () => new PrinterFailure('invalid_project');
  const materials = Array.isArray(setup?.materials) ? setup.materials : [];
  const names = materials.map((material) => material?.name);
  if (
    !isRef(setup?.machine) ||
    !(PLATE_TYPES as readonly string[]).includes(setup.plateType) ||
    materials.length === 0 ||
    materials.length > MAX_MATERIALS ||
    new Set(names).size !== names.length ||
    materials.some((item) => !isRef(item.profile) || typeof item.name !== 'string' || !item.name.trim()) ||
    !QUALITIES.every((quality) => isRef(setup.processes?.[quality])) ||
    (!!setup.base && (typeof setup.base.vendor !== 'string' || typeof setup.base.machine !== 'string'))
  )
    throw invalid();
  return {
    ...(setup.base ? { base: { vendor: setup.base.vendor, machine: setup.base.machine } } : {}),
    machine: setup.machine,
    plateType: setup.plateType,
    materials: materials.map(({ name, profile }) => ({ name: name.trim().slice(0, 100), profile })),
    processes: { fine: setup.processes.fine, standard: setup.processes.standard, fast: setup.processes.fast },
  };
}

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

const normalise = (model: string) => model.toLowerCase().replace(/bambu lab|original prusa|[^a-z0-9+]/g, '');

/** The built-in profile for a known model with the usual 0.4 mm nozzle. */
export function suggestMachine(model: string | null, machines: MachineProfileInfo[]): MachineProfileInfo | null {
  if (!model) return null;
  const wanted = normalise(model);
  return machines.find((item) => item.nozzle === 0.4 && normalise(item.model) === wanted) ?? null;
}

@Injectable()
export class SlicerProfiles {
  constructor(
    @Inject(PrinterStore) private readonly store: PrinterStore,
    @Inject(SlicerClient) private readonly client: SlicerClient,
  ) {}

  of(printerId: number): Promise<PrinterSlicingRow | null> {
    return this.store.tables.printerSlicing.get(printerId);
  }

  /** Which of these imported profiles still exist. */
  async existing(ids: readonly number[]): Promise<Set<number>> {
    if (ids.length === 0) return new Set();
    const rows = await this.store.tables.slicerProfiles.find({ where: { id: { in: [...new Set(ids)] } } });
    return new Set(rows.map((row) => row.id));
  }

  imported(): Promise<SlicerProfileRow[]> {
    return this.store.tables.slicerProfiles.find({ orderBy: [{ field: 'name' }], limit: 500 });
  }

  /** Stores an OrcaSlicer profile a manager exported. */
  async import(text: string): Promise<SlicerProfileRow> {
    const invalid = () => new PrinterFailure('profile_invalid');
    if (Buffer.byteLength(text) > MAX_PROFILE_BYTES) throw invalid();
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw invalid();
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw invalid();
    const content = { ...(parsed as Record<string, unknown>) };
    const kind = kindOf(content);
    const name = typeof content['name'] === 'string' ? content['name'].trim().slice(0, 200) : '';
    if (!kind || !name) throw invalid();
    delete content['post_process'];
    await this.requireUsable(kind, name, content);
    return this.store.tables.slicerProfiles.insert({ kind, name, content });
  }

  /** Refuses what could never be sliced with, as far as the slicer can tell now; `save` checks again. */
  private async requireUsable(kind: ProfileKind, name: string, content: Record<string, unknown>): Promise<void> {
    let values: ProfileValues | undefined;
    try {
      values = (await this.client.resolve({ [kind]: { content } }))[kind];
    } catch (error) {
      if (!(error instanceof SlicerError)) throw error;
      if (error.problem === 'unknown_profile') throw new PrinterFailure('profile_parent_unknown', { name });
      return;
    }
    if (!values || kind !== 'machine') return;
    volumeOf(values);
    requireOneNozzle(values);
  }

  async removeImported(id: number): Promise<SlicerProfileRow> {
    const profile = await this.store.tables.slicerProfiles.get(id);
    if (!profile) throw new PrinterFailure('profile_missing');
    await this.store.tables.slicerProfiles.delete({ id });
    return profile;
  }

  /** What the sidecar has to be told to use this profile. */
  async selection(kind: ProfileKind, ref: ProfileRef): Promise<ProfileSelection> {
    if (ref.source === 'builtin') return { vendor: ref.vendor, name: ref.name };
    const row = await this.store.tables.slicerProfiles.get(ref.id);
    if (!row || row.kind !== kind) throw new PrinterFailure('profile_unknown');
    return { content: row.content as Record<string, unknown> };
  }

  private async resolved(kind: ProfileKind, ref: ProfileRef): Promise<ProfileValues> {
    const selection = await this.selection(kind, ref);
    const answer = await this.client.resolve({ [kind]: selection }).catch((error: unknown) => {
      const orphan = error instanceof SlicerError && error.problem === 'unknown_profile' && selection.content;
      if (!orphan) throw error;
      throw new PrinterFailure('profile_parent_unknown', { name: String(selection.content?.['name'] ?? '') });
    });
    const values = answer[kind];
    if (!values) throw new PrinterFailure('profile_unknown');
    return values;
  }

  /** The names profiles may list this printer by: the built-in one it is or inherits from, and an own one's. */
  private async printerNames(ref: ProfileRef, machine: ProfileValues): Promise<{ system: string; own: string }> {
    if (ref.source === 'builtin') return { system: ref.name, own: ref.name };
    const own = (await this.store.tables.slicerProfiles.get(ref.id))?.name ?? '';
    // The sidecar names an own printer profile after the built-in one it inherits from.
    return { system: first(machine['name']) ?? own, own };
  }

  private async cacheOf(setup: SlicingSetup): Promise<MachineCache> {
    const machine = await this.resolved('machine', setup.machine);
    const volume = volumeOf(machine);
    requireOneNozzle(machine);
    const { system, own } = await this.printerNames(setup.machine, machine);
    const materialTypes: Record<string, string | null> = {};
    const filaments: Record<string, MaterialProfile> = {};
    for (const material of setup.materials) {
      const values = await this.resolved('filament', material.profile);
      requireFits(values, [system, own]);
      materialTypes[material.name] = first(values['filament_type']);
      filaments[material.name] = materialProfileOf(values);
    }
    const layerHeights = {} as MachineCache['layerHeights'];
    const defaults = {} as MachineCache['defaults'];
    let towerWidth = 35;
    for (const quality of QUALITIES) {
      const values = await this.resolved('process', setup.processes[quality]);
      // OrcaSlicer checks the process against the printer the own one inherits from.
      requireFits(values, [system]);
      layerHeights[quality] = number(values['layer_height']);
      defaults[quality] = { ...defaultsOf(values, 'process'), curr_bed_type: setup.plateType };
      towerWidth = Math.max(towerWidth, number(values['prime_tower_width']) ?? 0);
    }
    const all = Object.values(filaments);
    return {
      volume,
      nozzle: number(machine['nozzle_diameter']) ?? 0.4,
      limits: {
        ...NO_LIMITS,
        minLayerHeight: number(machine['min_layer_height']),
        maxLayerHeight: number(machine['max_layer_height']),
        maxSpeed: number(machine['machine_max_speed_x']),
        // Of the hottest material; a slice is held to the materials it uses.
        maxNozzleTemperature: all.every((item) => item.maxNozzleTemperature !== null)
          ? Math.max(...all.map((item) => item.maxNozzleTemperature as number))
          : null,
        maxBedTemperature: 120,
      },
      layerHeights,
      defaults,
      materialTypes,
      filaments,
      towerWidth,
    };
  }

  async save(printer: PrinterRow, input: SlicingInput): Promise<PrinterSlicingRow> {
    const current = await this.of(printer.id);
    let setup = (current?.setup ?? null) as SlicingSetup | null;
    let machine = (current?.machine ?? null) as MachineCache | null;
    if (input.setup !== undefined) {
      setup = input.setup === null ? null : checkedSetup(input.setup);
      machine = setup ? await this.cacheOf(setup) : null;
    }
    const row = {
      printerId: printer.id,
      membersMaySlice: input.membersMaySlice ?? current?.membersMaySlice ?? true,
      membersAdvanced: input.membersAdvanced ?? current?.membersAdvanced ?? true,
      setup,
      machine,
    };
    await this.store.tables.printerSlicing.upsert(row, { conflictOn: ['printerId'] });
    return row;
  }
}
