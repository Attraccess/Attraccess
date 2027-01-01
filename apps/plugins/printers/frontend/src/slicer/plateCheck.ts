// What the editor finds out about the plate as it stands: what fits, what is in the way and which spools it prints in.
import { colorUses, slotPicker } from '../../../shared/slicer/colors';
import { footprint, placementIssue, type PlacementIssue, type Rect } from '../../../shared/slicer/geometry';
import { isOffered } from '../../../shared/slicer/materials';
import type { OfferedFilament } from '../../../shared/slicer/materials';
import type { BuildVolume, FilamentSlot, MeshInfo, PlateObject, SlicerContext } from '../../../shared/slicer/types';
import { hasOverhangs, placedBounds, type DisplayMesh } from './scene/meshData';
import { slotName } from '../shared/slotName';

/** A model without a colour of its own, on a printer that names none. */
const PLAIN = '#8fa3b8';

export interface PlateCheck {
  /** The footprints of the objects. */
  taken: Rect[];
  /** Ids of the objects that do not fit. */
  marked: Set<string>;
  /** The first object that does not fit, and why. */
  misplaced: { issue: PlacementIssue; name: string } | null;
  overhangs: boolean;
}

/** Objects whose mesh is not loaded yet are left out. */
export function checkPlate(
  objects: PlateObject[],
  meshes: ReadonlyMap<string, DisplayMesh>,
  volume: BuildVolume,
): PlateCheck {
  const check: PlateCheck = { taken: [], marked: new Set(), misplaced: null, overhangs: false };
  for (const object of objects) {
    const mesh = meshes.get(object.meshId);
    if (!mesh) continue;
    const bounds = placedBounds(mesh, object);
    check.taken.push(footprint(bounds));
    check.overhangs ||= hasOverhangs(mesh, object);
    const issue = placementIssue(bounds, volume);
    if (!issue) continue;
    check.marked.add(object.id);
    check.misplaced ??= { issue, name: object.name };
  }
  return check;
}

export type PickSlot = (chosen: number | null, color: string | null) => number | null;

export interface PlateColors {
  /** The slot a colour of the plate prints in, as the server picks it. */
  pick: PickSlot;
  /** Per object: its own colour and the painted ones, as they will be printed. */
  colors: Map<string, string[]>;
  /** A slot the plate prints from whose material nobody can slice for here. */
  refused: FilamentSlot | null;
}

export function plateColors(
  objects: PlateObject[],
  meshInfos: MeshInfo[],
  { slots, spool }: Pick<SlicerContext, 'slots' | 'spool'>,
  /** Missing while they are read: then nothing is refused yet. */
  filaments: readonly OfferedFilament[] | undefined,
): PlateColors {
  const meshOf = (id: string) => meshInfos.find((mesh) => mesh.id === id);
  const offered = (slot: FilamentSlot) => !filaments || isOffered(slot, filaments);
  const pick = slotPicker(objects, meshOf, slots, offered);
  const slotFor = (chosen: number | null, color: string | null) => {
    const number = pick(chosen, color);
    return slots.find((slot) => slot.slot === number);
  };
  // Without a changer everything prints in one material.
  const printed = (chosen: number | null, color: string | null) =>
    (slots.length ? slotFor(chosen, color) : spool)?.color ?? color ?? PLAIN;
  const colorsOf = (object: PlateObject): string[] => {
    const mesh = meshOf(object.meshId);
    const base = printed(object.slot, mesh?.color ?? null);
    const painted = (mesh?.paintColors ?? []).map((color, index) =>
      slots.length ? printed(object.paintSlots[index] ?? null, color) : base,
    );
    return [base, ...painted];
  };
  const used = colorUses(objects, meshOf).map(({ chosen, color }) => slotFor(chosen, color));
  return {
    pick,
    colors: new Map(objects.map((object) => [object.id, colorsOf(object)])),
    refused: used.find((slot) => slot && !offered(slot)) ?? null,
  };
}

/** What keeps the plate from being sliced, in words. */
export function plateObstacles(
  { misplaced }: PlateCheck,
  refused: FilamentSlot | null,
  t: (key: string, values?: Record<string, string>) => string,
): string[] {
  const obstacles: string[] = [];
  if (misplaced) obstacles.push(t(`slicer.problem.${misplaced.issue}`, { name: misplaced.name }));
  if (refused) {
    const slot = slotName(refused.name, t);
    obstacles.push(t('slicer.problem.not_offered', { slot, type: refused.type ?? '' }));
  }
  return obstacles;
}
