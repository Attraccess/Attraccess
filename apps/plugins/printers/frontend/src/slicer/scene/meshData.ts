// The display meshes and layer previews as the API sends them, and what the editor works out from them.
import { boundsOf, turned } from '../../../../shared/slicer/geometry';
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
}

export function readLayerPath(data: ArrayBuffer): LayerPath {
  const length = new DataView(data).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, length))) as {
    layers: LayerPath['layers'];
    features: string[];
    segments: number;
  };
  const at = 4 + length;
  return {
    layers: header.layers,
    features: header.features,
    lines: new Float32Array(data, at, header.segments * 4),
    feature: new Uint8Array(data, at + header.segments * 16, header.segments),
    tool: new Uint8Array(data, at + header.segments * 17, header.segments),
  };
}

/** The size of an object as it stands. */
export function placedSize(mesh: DisplayMesh, placement: Placement): Vec3 {
  const { min, max } = boundsOf(turned(mesh.positions, placement));
  return [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
}

/** Whether faces hang in the air steeply enough that supports are likely needed (more than about 1 cm²). */
export function hasOverhangs(mesh: DisplayMesh, placement: Placement): boolean {
  const points = turned(mesh.positions, placement);
  const floor = boundsOf(points).min[2] + 0.5;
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
