// A file as it stands on one printer: what is common to all printers joined with what that printer keeps of its own,
// and taken apart again when it is saved.
import { applicableOptions, isPrinterOption, type PrinterLimits } from '../../shared/slicer/options';
import type {
  CommonChoices,
  CommonObject,
  PlateObject,
  PlateSpot,
  SliceChoices,
  Vec3,
} from '../../shared/slicer/types';
import type { SlicePlateRow, SliceProjectRow } from '../storage';
import { hashOf } from './fingerprint';

export type Spots = Record<string, PlateSpot>;

export const spotsOf = (plate: Pick<SlicePlateRow, 'spots'> | null | undefined): Spots => (plate?.spots ?? {}) as Spots;

export const commonObject = ({ id, meshId, name, rotation, scale }: PlateObject): CommonObject => ({
  id,
  meshId,
  name,
  rotation,
  scale,
});

export const spotOf = ({ x, y, slot, paintSlots }: PlateObject): PlateSpot => ({ x, y, slot, paintSlots });

/** The common choices, and the printer's own: its material and its part of "More options". */
export function splitChoices({ material, advanced, ...rest }: SliceChoices) {
  const entries = Object.entries(advanced);
  const common: CommonChoices = {
    ...rest,
    advanced: Object.fromEntries(entries.filter(([key]) => !isPrinterOption(key))),
  };
  return { common, material, printer: Object.fromEntries(entries.filter(([key]) => isPrinterOption(key))) };
}

export function joinChoices(
  project: Pick<SliceProjectRow, 'choices'>,
  plate: Pick<SlicePlateRow, 'material' | 'advanced'> | null | undefined,
): SliceChoices {
  const common = project.choices as CommonChoices;
  return {
    ...common,
    material: plate?.material ?? null,
    advanced: { ...common.advanced, ...((plate?.advanced ?? {}) as SliceChoices['advanced']) },
  };
}

/** The objects with their places; those without one yet stand where `spare` says. */
export function placed(
  objects: readonly CommonObject[],
  spots: Spots,
  spare: (object: CommonObject) => [number, number],
  paintCount: (meshId: string) => number,
): PlateObject[] {
  return objects.map((object) => {
    const spot = spots[object.id];
    if (spot) return { ...object, ...spot };
    const [x, y] = spare(object);
    return { ...object, x, y, slot: null, paintSlots: Array<null>(paintCount(object.meshId)).fill(null) };
  });
}

/**
 * Stands for what a slice for one printer is made from, apart from the printer's setup. Objects that have no place yet
 * make it differ from every slice, so no places have to be worked out to tell that a result is outdated. Settings the
 * printer cannot use are not sliced, so changing them leaves its result as it is.
 */
export function inputOf(
  project: Pick<SliceProjectRow, 'objects' | 'choices'>,
  plate: Pick<SlicePlateRow, 'spots' | 'material' | 'advanced'> | null | undefined,
  limits: PrinterLimits,
): string {
  const spots = spotsOf(plate);
  const choices = joinChoices(project, plate);
  return hashOf([
    (project.objects as CommonObject[]).map((object) => ({ ...object, ...spots[object.id] })),
    { ...choices, advanced: applicableOptions(choices.advanced, limits).applied },
  ]);
}

/** The extents along x, y and z in the order of the objects. */
export type Extents = readonly Vec3[];
