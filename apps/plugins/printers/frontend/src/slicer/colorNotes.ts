import type { MeshInfo, PlateObject } from '../../../shared/slicer/types';

/** What happens to the colours of the models on the plate, before a slice says it in its own notes. */
export function colorNotes(objects: PlateObject[], meshes: MeshInfo[], slotCount: number, hasResult: boolean) {
  if (hasResult) return { isColorLost: false, areColorsDropped: false };
  const inUse = meshes.filter((mesh) => objects.some(({ meshId }) => meshId === mesh.id));
  return {
    isColorLost: slotCount === 0 && inUse.some((mesh) => mesh.paintColors.length > 0),
    areColorsDropped: inUse.some((mesh) => mesh.colorsDropped),
  };
}
