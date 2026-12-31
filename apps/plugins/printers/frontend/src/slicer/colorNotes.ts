import { mergesColors } from '../../../shared/slicer/colors';
import type { FilamentSlot, MeshInfo, PlateObject } from '../../../shared/slicer/types';
import type { PickSlot } from './plateCheck';

/** What happens to the colours of the models on the plate, before a slice says it in its own notes. */
export function colorNotes(
  objects: PlateObject[],
  meshes: MeshInfo[],
  slots: FilamentSlot[],
  pick: PickSlot,
  hasResult: boolean,
) {
  if (hasResult) return { isColorLost: false, areColorsMerged: false, areColorsDropped: false };
  const meshOf = (id: string) => meshes.find((mesh) => mesh.id === id);
  const inUse = meshes.filter((mesh) => objects.some(({ meshId }) => meshId === mesh.id));
  return {
    isColorLost: slots.length === 0 && inUse.some((mesh) => mesh.paintColors.length > 0),
    areColorsMerged: mergesColors(objects, meshOf, slots, pick),
    areColorsDropped: inUse.some((mesh) => mesh.colorsDropped),
  };
}
