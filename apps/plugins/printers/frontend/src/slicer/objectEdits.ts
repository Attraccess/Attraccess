// What the tools do to the parts of a plate, worked out before it is applied.
import { around, arrangeOnBed, freeSpots, multiplyQuat, onBed, type Rect } from '../../../shared/slicer/geometry';
import type { BuildVolume, PlateObject, Quat, Vec3 } from '../../../shared/slicer/types';
import { randomId } from '../shared/randomId';
import { placedSize, type DisplayMesh } from './scene/meshData';

/** What the server keeps: the scale per axis and the position. */
const SCALE = { min: 0.001, max: 1000 };
const MAX_POSITION = 10_000;

export const onPlateRange = (value: number) => Math.max(-MAX_POSITION, Math.min(MAX_POSITION, value));

/** The object at another size, the same on all axes; null when that is too small or too large. */
export function scaledBy({ scale }: Pick<PlateObject, 'scale'>, factor: number): Vec3 | null {
  const next = scale.map((value) => Math.round(value * factor * 1e5) / 1e5) as Vec3;
  return next.every((value) => value >= SCALE.min && value <= SCALE.max) ? next : null;
}

/** The object turned further by `by`, about the axes of the plate. */
export const turnedBy = (object: PlateObject, by: Quat): PlateObject => ({
  ...object,
  rotation: multiplyQuat(by, object.rotation),
});

/** How small and large the first axis can become while the others go along. */
export const sizeRange = ({ scale }: Pick<PlateObject, 'scale'>) => ({
  min: (SCALE.min / Math.min(...scale)) * scale[0],
  max: (SCALE.max / Math.max(...scale)) * scale[0],
});

type Meshes = ReadonlyMap<string, DisplayMesh>;

/** Where each object goes when all are set out anew, by id; null when they do not all fit. */
export function arranged(
  objects: PlateObject[],
  meshes: Meshes,
  volume: BuildVolume,
): Map<string, { x: number; y: number }> | null {
  const sizes = objects.map((item): [number, number] => {
    const source = meshes.get(item.meshId);
    const [width, depth] = source ? placedSize(source, item) : [0, 0];
    return [width, depth];
  });
  const places = arrangeOnBed(sizes, volume);
  return places && new Map(objects.map(({ id }, index) => [id, { x: places[index][0], y: places[index][1] }]));
}

/** A copy of an object on a free spot; null when there is none. */
export function copied(
  object: PlateObject,
  mesh: DisplayMesh,
  volume: BuildVolume,
  taken: readonly Rect[],
): PlateObject | null {
  const [width, depth] = placedSize(mesh, object);
  const [[x, y]] = freeSpots([[width, depth]], volume, taken);
  // Without a free spot it names one off the plate.
  return onBed(around([x, y], [width, depth]), volume) ? { ...object, id: randomId(), x, y } : null;
}
