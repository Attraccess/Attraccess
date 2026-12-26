// Placing objects on the bed, the same in the editor and on the server.
import type { BuildVolume, Placement, Quat, Vec3 } from './types';

export interface Bounds {
  min: Vec3;
  max: Vec3;
}

/** The rotation matrix of a quaternion, row by row. */
export function matrixOf([x, y, z, w]: Quat): number[] {
  const n = Math.hypot(x, y, z, w) || 1;
  const [a, b, c, d] = [x / n, y / n, z / n, w / n];
  return [
    1 - 2 * (b * b + c * c),
    2 * (a * b - c * d),
    2 * (a * c + b * d),
    2 * (a * b + c * d),
    1 - 2 * (a * a + c * c),
    2 * (b * c - a * d),
    2 * (a * c - b * d),
    2 * (b * c + a * d),
    1 - 2 * (a * a + b * b),
  ];
}

export function multiplyQuat([ax, ay, az, aw]: Quat, [bx, by, bz, bw]: Quat): Quat {
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

export function axisRotation(axis: 0 | 1 | 2, degrees: number): Quat {
  const half = (degrees * Math.PI) / 360;
  const q: Quat = [0, 0, 0, Math.cos(half)];
  q[axis] = Math.sin(half);
  return q;
}

/** The rotation that turns a face with this normal flat onto the plate. */
export function layFlatRotation([x, y, z]: Vec3): Quat {
  const n = Math.hypot(x, y, z) || 1;
  const [a, b, c] = [x / n, y / n, z / n];
  // From the normal to (0, 0, -1).
  if (c > 0.999999) return [1, 0, 0, 0];
  const q: Quat = [-b, a, 0, 1 - c];
  const length = Math.hypot(...q) || 1;
  return q.map((value) => value / length) as Quat;
}

/** Scaled and rotated vertices, before they are moved onto the bed. */
export function turned(positions: ArrayLike<number>, { rotation, scale }: Placement): Float64Array {
  const m = matrixOf(rotation);
  const out = new Float64Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i] * scale[0];
    const y = positions[i + 1] * scale[1];
    const z = positions[i + 2] * scale[2];
    out[i] = m[0] * x + m[1] * y + m[2] * z;
    out[i + 1] = m[3] * x + m[4] * y + m[5] * z;
    out[i + 2] = m[6] * x + m[7] * y + m[8] * z;
  }
  return out;
}

export function boundsOf(positions: ArrayLike<number>): Bounds {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3)
    for (let axis = 0; axis < 3; axis++) {
      const value = positions[i + axis];
      if (value < min[axis]) min[axis] = value;
      if (value > max[axis]) max[axis] = value;
    }
  return { min, max };
}

/** The vertices where they are printed: footprint centred on `x`/`y`, lowest point on the plate. */
export function placedPositions(positions: ArrayLike<number>, placement: Placement): Float64Array {
  const out = turned(positions, placement);
  const { min, max } = boundsOf(out);
  const dx = placement.x - (min[0] + max[0]) / 2;
  const dy = placement.y - (min[1] + max[1]) / 2;
  for (let i = 0; i < out.length; i += 3) {
    out[i] += dx;
    out[i + 1] += dy;
    out[i + 2] -= min[2];
  }
  return out;
}

export interface Rect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export const rectOf = (points: readonly (readonly [number, number])[]): Rect => ({
  minX: Math.min(...points.map(([x]) => x)),
  minY: Math.min(...points.map(([, y]) => y)),
  maxX: Math.max(...points.map(([x]) => x)),
  maxY: Math.max(...points.map(([, y]) => y)),
});

export const footprint = ({ min, max }: Bounds): Rect => ({ minX: min[0], minY: min[1], maxX: max[0], maxY: max[1] });

/** The footprint of `size` around its centre. */
export const around = ([x, y]: readonly [number, number], [width, depth]: readonly [number, number]): Rect => ({
  minX: x - width / 2,
  minY: y - depth / 2,
  maxX: x + width / 2,
  maxY: y + depth / 2,
});

export const overlaps = (a: Rect, b: Rect, gap = 0): boolean =>
  a.minX < b.maxX + gap && b.minX < a.maxX + gap && a.minY < b.maxY + gap && b.minY < a.maxY + gap;

/** Whether a point lies inside a polygon (ray casting). */
export function inside([x, y]: readonly [number, number], polygon: readonly (readonly [number, number])[]): boolean {
  let within = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) within = !within;
  }
  return within;
}

const TOLERANCE = 0.01;

/** Whether a footprint lies on the bed, clear of the excluded areas. Round beds are checked at the corners. */
export function onBed(rect: Rect, volume: BuildVolume): boolean {
  const corners: [number, number][] = [
    [rect.minX + TOLERANCE, rect.minY + TOLERANCE],
    [rect.maxX - TOLERANCE, rect.minY + TOLERANCE],
    [rect.maxX - TOLERANCE, rect.maxY - TOLERANCE],
    [rect.minX + TOLERANCE, rect.maxY - TOLERANCE],
  ];
  return (
    corners.every((corner) => inside(corner, volume.bed)) &&
    !volume.excluded.some((area) => area.length > 2 && overlaps(rect, rectOf(area), -TOLERANCE))
  );
}

export type PlacementIssue = 'off_bed' | 'too_tall';

export function placementIssue(bounds: Bounds, volume: BuildVolume): PlacementIssue | null {
  if (bounds.max[2] - bounds.min[2] > volume.height + TOLERANCE) return 'too_tall';
  return onBed(footprint(bounds), volume) ? null : 'off_bed';
}

/**
 * Puts the footprints next to each other in rows, centred on the bed. Returns the centre of each, or null when they do
 * not fit.
 */
export function arrange(sizes: readonly [number, number][], volume: BuildVolume, gap = 6): [number, number][] | null {
  const bed = rectOf(volume.bed);
  const width = bed.maxX - bed.minX;
  const order = sizes.map((_, index) => index).sort((a, b) => sizes[b][1] - sizes[a][1]);
  const rows: { items: number[]; width: number; depth: number }[] = [];
  for (const index of order) {
    const [w, d] = sizes[index];
    if (w > width) return null;
    let row = rows.find((candidate) => candidate.width + gap + w <= width);
    if (!row) rows.push((row = { items: [], width: -gap, depth: d }));
    row.items.push(index);
    row.width += gap + w;
  }
  const depth = rows.reduce((sum, row) => sum + row.depth + gap, -gap);
  if (depth > bed.maxY - bed.minY) return null;
  const centres: [number, number][] = [];
  let y = (bed.minY + bed.maxY - depth) / 2;
  for (const row of rows) {
    let x = (bed.minX + bed.maxX - row.width) / 2;
    for (const index of row.items) {
      centres[index] = [x + sizes[index][0] / 2, y + row.depth / 2];
      x += sizes[index][0] + gap;
    }
    y += row.depth + gap;
  }
  return centres;
}

/**
 * A free spot for each footprint beside what stands already, as close to the middle as possible. What fits on the bed
 * but finds no room goes next to it, where it shows as not on the plate; what is larger than the bed goes to the middle.
 */
export function freeSpots(
  sizes: readonly [number, number][],
  volume: BuildVolume,
  occupied: readonly Rect[],
  gap = 6,
): [number, number][] {
  const bed = rectOf(volume.bed);
  const centre: [number, number] = [(bed.minX + bed.maxX) / 2, (bed.minY + bed.maxY) / 2];
  const taken = [...occupied];
  // Coarser on a large bed, or the search would take seconds there.
  const step = Math.max(3, (bed.maxX - bed.minX) / 80);
  const steps = (from: number, to: number): number[] => {
    const values = [to];
    for (let value = from; value < to; value += step) values.push(value);
    return values;
  };
  const places: [number, number][] = [];
  /** Sizes that found no spot: what is no smaller finds none either, and the search is long. */
  const without: (readonly [number, number])[] = [];
  const spotFor = ([width, depth]: readonly [number, number]): [number, number] | undefined => {
    if (without.some((size) => size[0] <= width && size[1] <= depth)) return undefined;
    // The middle itself first, then the grid.
    const xs = [centre[0], ...steps(bed.minX, bed.maxX - width).map((x) => x + width / 2)];
    const ys = [centre[1], ...steps(bed.minY, bed.maxY - depth).map((y) => y + depth / 2)];
    const fits = (at: [number, number]) => {
      const rect = around(at, [width, depth]);
      return !taken.some((other) => overlaps(other, rect, gap)) && onBed(rect, volume);
    };
    const spot = xs
      .flatMap((x) =>
        ys.map((y) => ({ at: [x, y] as [number, number], far: Math.hypot(x - centre[0], y - centre[1]) })),
      )
      .sort((a, b) => a.far - b.far)
      .find(({ at }) => fits(at));
    if (!spot) without.push([width, depth]);
    return spot?.at;
  };
  const largestFirst = sizes
    .map((_, index) => index)
    .sort((a, b) => sizes[b][0] * sizes[b][1] - sizes[a][0] * sizes[a][1]);
  for (const index of largestFirst) {
    const [width, depth] = sizes[index];
    const tooLarge = width > bed.maxX - bed.minX || depth > bed.maxY - bed.minY;
    const outside = Math.max(bed.maxX, ...taken.map((rect) => rect.maxX)) + gap + width / 2;
    places[index] = spotFor(sizes[index]) ?? (tooLarge ? centre : [outside, centre[1]]);
    taken.push(around(places[index], sizes[index]));
  }
  return places;
}

const allOnBed = (places: [number, number][], sizes: readonly [number, number][], volume: BuildVolume) =>
  places.every((place, index) => onBed(around(place, sizes[index]), volume));

/**
 * Places for all footprints on an empty bed: in rows, or around excluded areas and round edges. What does not fit goes
 * next to the bed, as with `freeSpots`.
 */
export function placesOnBed(sizes: readonly [number, number][], volume: BuildVolume): [number, number][] {
  const rows = arrange(sizes, volume);
  return rows && allOnBed(rows, sizes, volume) ? rows : freeSpots(sizes, volume, []);
}

/** Places for all footprints together; null when they do not all fit. */
export function arrangeOnBed(sizes: readonly [number, number][], volume: BuildVolume): [number, number][] | null {
  const places = placesOnBed(sizes, volume);
  return allOnBed(places, sizes, volume) ? places : null;
}

/**
 * A place for the prime tower of `size` mm that lies on the bed and keeps clear of the objects: the free spot farthest
 * from the middle, and of equal ones the front one: a tower of many colours grows to the back. Null when there is none.
 * Returns the lower left corner.
 */
export function towerPosition(
  objects: readonly Rect[],
  volume: BuildVolume,
  size: [number, number],
  gap = 5,
): [number, number] | null {
  const bed = rectOf(volume.bed);
  const centre = [(bed.minX + bed.maxX) / 2, (bed.minY + bed.maxY) / 2];
  let best: { at: [number, number]; distance: number } | null = null;
  const step = 5;
  for (let x = bed.minX + gap; x + size[0] <= bed.maxX - gap; x += step)
    for (let y = bed.minY + gap; y + size[1] <= bed.maxY - gap; y += step) {
      const tower = { minX: x, minY: y, maxX: x + size[0], maxY: y + size[1] };
      if (!onBed(tower, volume) || objects.some((object) => overlaps(object, tower, gap))) continue;
      const distance = Math.hypot(x + size[0] / 2 - centre[0], y + size[1] / 2 - centre[1]);
      const farther = best ? distance - best.distance : Infinity;
      if (farther > 1e-6 || (best && farther > -1e-6 && y < best.at[1])) best = { at: [x, y], distance };
    }
  return best?.at ?? null;
}
