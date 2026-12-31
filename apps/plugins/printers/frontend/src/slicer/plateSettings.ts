// What the choices of a file come to on the printer it is shown for: nozzle, plate and profiles as the server takes them,
// and what is chosen but no longer offered.
import { colorUses } from '../../../shared/slicer/colors';
import { shownNozzle, shownPlate } from '../../../shared/slicer/choices';
import {
  filamentOf,
  filamentsFor,
  nozzleLimit,
  processKeyOf,
  shownDefaults,
  singleFilament,
  type OfferedFilament,
} from '../../../shared/slicer/materials';
import type { PlateType, PrinterLimits } from '../../../shared/slicer/options';
import {
  SINGLE_MATERIAL,
  type FilamentSlot,
  type MeshInfo,
  type NozzleProfiles,
  type NozzleView,
  type OfferedProcess,
  type PlateObject,
  type SliceChoices,
  type SlicerContext,
} from '../../../shared/slicer/types';
import type { PickSlot } from './plateCheck';

/** A filament the plate prints in. */
export interface UsedFilament {
  /** Its key in `SliceChoices.filaments`. */
  place: string;
  /** Null: everything prints in the one material. */
  slot: FilamentSlot | null;
  /** What it can be sliced as. */
  options: OfferedFilament[];
  filament: OfferedFilament | null;
  /** The chosen one, when it is not offered any more. */
  gone: string | null;
}

export interface PlateSettings {
  nozzle: NozzleView;
  isNozzleGone: boolean;
  plate: PlateType;
  isPlateGone: boolean;
  process: OfferedProcess | null;
  isProcessGone: boolean;
  used: UsedFilament[];
  /** What the printer, the nozzle and the filaments allow. */
  limits: PrinterLimits;
  /** The values of "All settings" while nothing is changed there. */
  defaults: Record<string, string>;
}

/** The nozzle a file is shown for; one that is still offered stands in for one that is not. */
export function nozzleOf(choices: Pick<SliceChoices, 'nozzle'>, context: SlicerContext): NozzleView {
  const named = (key: string) => context.nozzles.find((nozzle) => nozzle.key === key);
  return named(shownNozzle(choices, context)) ?? named(context.nozzle) ?? context.nozzles[0];
}

function usedFilaments(
  objects: PlateObject[],
  meshes: MeshInfo[],
  choices: SliceChoices,
  { slots, spool }: SlicerContext,
  profiles: NozzleProfiles,
  pick: PickSlot,
): UsedFilament[] {
  const gone = (place: string) => {
    const chosen = choices.filaments[place];
    return chosen !== undefined && !profiles.filaments.some(({ key }) => key === chosen) ? chosen : null;
  };
  if (slots.length === 0) {
    const filament = singleFilament(spool, choices.filaments[SINGLE_MATERIAL], profiles);
    const place = SINGLE_MATERIAL;
    return [{ place, slot: null, options: profiles.filaments, filament, gone: gone(place) }];
  }
  const meshOf = (id: string) => meshes.find((mesh) => mesh.id === id);
  const numbers = new Set(colorUses(objects, meshOf).map(({ chosen, color }) => pick(chosen, color)));
  return slots
    .filter(({ slot }) => numbers.has(slot))
    .map((slot) => {
      const place = String(slot.slot);
      const options = filamentsFor(slot, profiles.filaments);
      return { place, slot, options, filament: filamentOf(slot, choices, profiles), gone: gone(place) };
    });
}

/** `profiles` is missing while they are read. */
export function plateSettings(
  { objects, meshes, choices }: { objects: PlateObject[]; meshes: MeshInfo[]; choices: SliceChoices },
  context: SlicerContext,
  profiles: NozzleProfiles | undefined,
  pick: PickSlot,
): PlateSettings {
  const nozzle = nozzleOf(choices, context);
  const plate = shownPlate(choices, context);
  const key = profiles && processKeyOf(choices, profiles.qualities);
  const process = profiles?.processes.find((item) => item.key === key) ?? null;
  const used = profiles ? usedFilaments(objects, meshes, choices, context, profiles, pick) : [];
  const { limits } = nozzle;
  const maxNozzleTemperature = nozzleLimit(used.map(({ filament }) => filament)) ?? limits.maxNozzleTemperature;
  return {
    nozzle,
    isNozzleGone: nozzle.key !== shownNozzle(choices, context),
    plate,
    isPlateGone: !context.plates.includes(plate),
    process,
    isProcessGone: !!profiles && !process,
    used,
    limits: { ...limits, maxNozzleTemperature },
    defaults: shownDefaults(process?.defaults ?? {}, choices, used[0]?.filament, plate),
  };
}

/** What of the choices has to be chosen again before the plate can be sliced, in words. */
export function goneChoices(
  { isNozzleGone, isPlateGone, isProcessGone, used }: PlateSettings,
  t: (key: string, values?: Record<string, string>) => string,
): string[] {
  return [
    ...(isNozzleGone ? [t('slicer.problem.nozzleGone')] : []),
    ...(isPlateGone ? [t('slicer.problem.plateGone')] : []),
    ...(isProcessGone ? [t('slicer.problem.processGone')] : []),
    ...used.flatMap(({ gone }) => (gone ? [t('slicer.problem.filamentGone', { name: gone })] : [])),
  ];
}
