// The form state of a printer's slicing settings and the proposals it starts from.
import type { PlateType } from '../../../../shared/slicer/options';
import {
  profileKey,
  QUALITIES,
  type ProfileRef,
  type Quality,
  type SlicingSetup,
} from '../../../../shared/slicer/types';
import type { MachineOptions, MachineProfile } from '../slicerApi';

export interface SetupDraft {
  vendor: string | null;
  model: string | null;
  /** The printer profiles of the offered nozzles. */
  machines: ProfileRef[];
  /** Key of the usual one. */
  nozzle: string | null;
  plates: PlateType[];
  plate: PlateType;
  /** Null: all that fit. An empty list is a choice that was only begun. */
  filaments: string[] | null;
  /** Of each nozzle by its key; what is missing is proposed. */
  processes: Record<string, Partial<Record<Quality, ProfileRef>>>;
}

/** By the key of the nozzle; missing while they are read. */
export type NozzleOptions = ReadonlyMap<string, MachineOptions | undefined>;

export const refOf = ({ vendor, name }: MachineProfile): ProfileRef => ({ source: 'builtin', vendor, name });

/** The offered ones and the usual one among them, which goes to the first that is left. */
export const withUsual = <T>(offered: T[], usual: T): { offered: T[]; usual: T } => ({
  offered,
  usual: offered.length === 0 || offered.includes(usual) ? usual : offered[0],
});

export function withMachines(draft: SetupDraft, machines: ProfileRef[]): SetupDraft {
  const keys = machines.map(profileKey);
  return { ...draft, machines, nozzle: withUsual<string | null>(keys, draft.nozzle).usual };
}

/** Another printer model: nothing chosen for the old one holds for it. */
export function withModel(draft: SetupDraft, vendor: string, models: MachineProfile[]): SetupDraft {
  const profile = models.find((item) => item.nozzle === 0.4) ?? models[0];
  return withMachines(
    { ...draft, vendor, model: profile?.model ?? null, nozzle: null, filaments: null, processes: {} },
    profile ? [refOf(profile)] : [],
  );
}

export function draftOf(
  setup: SlicingSetup | null,
  machines: MachineProfile[],
  suggestion: MachineProfile | null | undefined,
): SetupDraft {
  const empty: SetupDraft = {
    vendor: null,
    model: null,
    machines: [],
    nozzle: null,
    plates: ['Textured PEI Plate'],
    plate: 'Textured PEI Plate',
    filaments: null,
    processes: {},
  };
  if (!setup) return suggestion ? withModel(empty, suggestion.vendor, [suggestion]) : empty;
  const chosen = setup.nozzles.map(({ machine }) => machine);
  const builtin = chosen.find((ref) => ref.source === 'builtin');
  return {
    vendor: builtin?.vendor ?? null,
    model: machines.find((item) => item.vendor === builtin?.vendor && item.name === builtin.name)?.model ?? null,
    machines: chosen,
    nozzle: setup.nozzle,
    plates: setup.plates,
    plate: setup.plate,
    filaments: setup.filaments,
    processes: Object.fromEntries(setup.nozzles.map(({ machine, processes }) => [profileKey(machine), processes])),
  };
}

/** How a quality's layers compare to the usual ones. */
const HEIGHT: Record<Quality, number> = { fine: 0.6, standard: 1, fast: 1.4 };

/** The three qualities a nozzle starts with: its printer profile's own, and those with thinner and thicker layers. */
function proposedProcesses({ processes, standardProcess, diameter }: MachineOptions) {
  const standard = processes.find(({ name }) => name === standardProcess) ?? processes[0];
  if (!standard) return {};
  const usual = standard.layerHeight ?? diameter / 2;
  const builtin = processes.filter(({ ref, layerHeight }) => ref.source === 'builtin' && layerHeight !== null);
  const closest = (target: number) =>
    [...builtin].sort((a, b) => Math.abs((a.layerHeight ?? 0) - target) - Math.abs((b.layerHeight ?? 0) - target))[0];
  return Object.fromEntries(
    QUALITIES.map((quality) => [
      quality,
      (quality === 'standard' ? standard : (closest(usual * HEIGHT[quality]) ?? standard)).ref,
    ]),
  );
}

/** Fills what is still empty from the printer profiles' own defaults. */
export function proposed(draft: SetupDraft, options: NozzleOptions): SetupDraft {
  const processes = { ...draft.processes };
  for (const key of draft.machines.map(profileKey)) {
    const known = options.get(key);
    if (known) processes[key] = { ...proposedProcesses(known), ...processes[key] };
  }
  return { ...draft, processes };
}

/** The setup to store, or null while something is missing. */
export function setupOf(draft: SetupDraft): SlicingSetup | null {
  const nozzles = draft.machines.flatMap((machine) => {
    const { fine, standard, fast } = draft.processes[profileKey(machine)] ?? {};
    return fine && standard && fast ? [{ machine, processes: { fine, standard, fast } }] : [];
  });
  const { nozzle, plates, plate, filaments } = draft;
  if (!nozzle || nozzles.length === 0 || nozzles.length < draft.machines.length) return null;
  if (plates.length === 0 || filaments?.length === 0) return null;
  return { nozzles, nozzle, plates, plate, filaments };
}
