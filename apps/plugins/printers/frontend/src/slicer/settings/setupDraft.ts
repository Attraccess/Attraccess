// The form state of a printer's slicing settings and the proposals it starts from.
import { MAX_MATERIALS } from '../../../../shared/slicer/limits';
import { QUALITIES, type ProfileRef, type Quality, type SlicingSetup } from '../../../../shared/slicer/types';
import type { MachineOptions, MachineProfile } from '../slicerApi';

export interface SetupDraft {
  /** The built-in printer whose process and filament profiles are offered. */
  vendor: string | null;
  machine: string | null;
  /** An imported printer profile used instead of the built-in one. */
  importedMachine: number | null;
  plateType: string;
  /** Null until chosen: a model that was just picked proposes its own. An empty list stays empty. */
  materials: SlicingSetup['materials'] | null;
  processes: Partial<Record<Quality, ProfileRef>>;
}

export const refKey = (ref: ProfileRef) => (ref.source === 'imported' ? `i:${ref.id}` : `b:${ref.vendor}/${ref.name}`);

/** `Bambu PLA Basic @BBL A1M` is offered to people as `Bambu PLA Basic`. */
export const materialName = (profile: string) => profile.split(' @')[0].trim();

export function draftOf(setup: SlicingSetup | null, suggestion: MachineProfile | null | undefined): SetupDraft {
  const machine = setup?.machine;
  const stored =
    machine?.source === 'builtin' ? { vendor: machine.vendor, machine: machine.name } : (setup?.base ?? null);
  return {
    vendor: stored?.vendor ?? (setup ? null : (suggestion?.vendor ?? null)),
    machine: stored?.machine ?? (setup ? null : (suggestion?.name ?? null)),
    importedMachine: machine?.source === 'imported' ? machine.id : null,
    plateType: setup?.plateType ?? 'Textured PEI Plate',
    materials: setup?.materials ?? null,
    processes: setup?.processes ?? {},
  };
}

/** The profile whose layer height is closest to `target`. */
const closest = (processes: MachineOptions['processes'], target: number) =>
  processes
    .filter((process) => process.layerHeight !== null)
    .sort((a, b) => Math.abs((a.layerHeight ?? 0) - target) - Math.abs((b.layerHeight ?? 0) - target))[0];

/** Fills what is still empty from the printer profile's own defaults. */
export function proposed(draft: SetupDraft, profile: MachineProfile, options: MachineOptions): SetupDraft {
  const builtin = (name: string): ProfileRef => ({ source: 'builtin', vendor: profile.vendor, name });
  const standard = options.processes.find((process) => process.name === profile.defaultProcess) ?? options.processes[0];
  const height = standard?.layerHeight ?? profile.nozzle / 2;
  const factor: Record<Quality, number> = { fine: 0.6, standard: 1, fast: 1.4 };
  const processes = { ...draft.processes };
  for (const quality of QUALITIES) {
    const match =
      quality === 'standard' ? standard : (closest(options.processes, height * factor[quality]) ?? standard);
    if (!processes[quality] && match) processes[quality] = builtin(match.name);
  }
  const defaults = profile.defaultFilaments.filter((name) => options.filaments.some((item) => item.name === name));
  const materials =
    draft.materials ??
    defaults.slice(0, MAX_MATERIALS).map((name) => ({ name: materialName(name), profile: builtin(name) }));
  return { ...draft, processes, materials };
}

/** The setup to store, or null while something is missing. */
export function setupOf(draft: SetupDraft): SlicingSetup | null {
  const machine: ProfileRef | null =
    draft.importedMachine !== null
      ? { source: 'imported', id: draft.importedMachine }
      : draft.vendor && draft.machine
        ? { source: 'builtin', vendor: draft.vendor, name: draft.machine }
        : null;
  const { fine, standard, fast } = draft.processes;
  if (!machine || !fine || !standard || !fast || !draft.materials?.length) return null;
  // Beside an imported printer profile, the built-in one the lists follow is stored too.
  const base =
    machine.source === 'imported' && draft.vendor && draft.machine
      ? { vendor: draft.vendor, machine: draft.machine }
      : null;
  return {
    machine,
    plateType: draft.plateType,
    materials: draft.materials,
    processes: { fine, standard, fast },
    ...(base ? { base } : {}),
  };
}
