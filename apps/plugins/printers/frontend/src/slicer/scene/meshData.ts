// The display meshes and layer previews as the API sends them, and what the editor works out from them.
import { boundsOf, turned, type Bounds } from '../../../../shared/slicer/geometry';
import type { Placement, Vec3 } from '../../../../shared/slicer/types';

export interface DisplayMesh {
  /** 9 numbers per triangle. */
  positions: Float32Array;
  /** Colour state per triangle: 0 the object's own, n the nth painted colour. */
  states: Uint8Array;
}

export function readDisplayMesh(data: ArrayBuffer): DisplayMesh {
  const triangles = new DataView(data).getUint32(0, true);
  return {
    positions: new Float32Array(data, 4, triangles * 9),
    states: new Uint8Array(data, 4 + triangles * 36, triangles),
  };
}

export interface LayerPath {
  layers: { z: number; start: number; count: number }[];
  features: string[];
  /** x1, y1, x2, y2 per segment. */
  lines: Float32Array;
  feature: Uint8Array;
  tool: Uint8Array;
  /** How wide and how high a segment was laid, in hundredths of a mm. */
  width: Uint8Array;
  height: Uint8Array;
  /** The print has more lines than are kept: the picture stops before its end. */
  truncated: boolean;
}

export function readLayerPath(data: ArrayBuffer): LayerPath {
  const length = new DataView(data).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, length))) as {
    layers: LayerPath['layers'];
    features: string[];
    segments: number;
    truncated?: boolean;
  };
  const at = 4 + length;
  /** The bytes of the nth list after the lines; a file of an older version may lack the last ones. */
  const bytes = (list: number, usual: number): Uint8Array => {
    const from = at + header.segments * (16 + list);
    return from + header.segments <= data.byteLength
      ? new Uint8Array(data, from, header.segments)
      : new Uint8Array(header.segments).fill(usual);
  };
  return {
    layers: header.layers,
    features: header.features,
    lines: new Float32Array(data, at, header.segments * 4),
    feature: bytes(0, 0),
    tool: bytes(1, 0),
    width: bytes(2, 45),
    height: bytes(3, 20),
    truncated: !!header.truncated,
  };
}

type Orientation = Pick<Placement, 'rotation' | 'scale'>;

/** What going through all vertices of a turned and scaled mesh finds out. */
interface Shape {
  /** Before the object is moved onto the bed. */
  bounds: Bounds;
  overhangs: boolean;
}

/** Per mesh and orientation: a move shifts an object without changing its shape, and comes many times a second. */
const shapes = new WeakMap<DisplayMesh, Map<string, Shape>>();

function shapeOf(mesh: DisplayMesh, { rotation, scale }: Orientation): Shape {
  const known = shapes.get(mesh) ?? new Map<string, Shape>();
  shapes.set(mesh, known);
  const key = JSON.stringify([rotation, scale]);
  let shape = known.get(key);
  if (!shape) {
    const points = turned(mesh.positions, { rotation, scale, x: 0, y: 0 });
    const bounds = boundsOf(points);
    shape = { bounds, overhangs: overhanging(points, bounds.min[2]) };
    known.set(key, shape);
  }
  return shape;
}

/** The bounds of `placedPositions`. */
export function placedBounds(mesh: DisplayMesh, placement: Placement): Bounds {
  const { min, max } = shapeOf(mesh, placement).bounds;
  const dx = placement.x - (min[0] + max[0]) / 2;
  const dy = placement.y - (min[1] + max[1]) / 2;
  return { min: [min[0] + dx, min[1] + dy, 0], max: [max[0] + dx, max[1] + dy, max[2] - min[2]] };
}

/** The size of an object as it stands. */
export function placedSize(mesh: DisplayMesh, placement: Orientation): Vec3 {
  const { min, max } = shapeOf(mesh, placement).bounds;
  return [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
}

/** Whether faces hang in the air steeply enough that supports are likely needed (more than about 1 cm²). */
export const hasOverhangs = (mesh: DisplayMesh, placement: Orientation): boolean => shapeOf(mesh, placement).overhangs;

function overhanging(points: Float64Array, lowest: number): boolean {
  const floor = lowest + 0.5;
  let area = 0;
  for (let i = 0; i < points.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = points.subarray(i, i + 9);
    const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
    const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    const length = Math.hypot(nx, ny, nz);
    // Faces on the plate hang on nothing.
    if (length > 0 && nz / length < -0.7071 && Math.max(az, bz, cz) > floor) area += length / 2;
    if (area > 100) return true;
  }
  return false;
}
