// Keeps the picture of a slice within what a browser draws, without holes in what is seen from outside.
import { copySegment, emptyPath, MAX_HUNDREDTHS, type Toolpath } from './toolpath';

/** Lines may leave their course by this much, in mm. The first steps cannot be seen. */
const TOLERANCES = [0.01, 0.03, 0.08, 0.15];
/** So many segments at most become one. */
const LONGEST_RUN = 48;
/** Closed surfaces: they are only in the layer they were printed in. */
const SURFACE = /top|bottom|ironing|bridge/i;
/** What walls and surfaces hide. */
const INSIDE = /inner|infill|internal|floating/i;

type Kind = 'surface' | 'inside' | 'shell';
const kindOf = (feature: string): Kind =>
  INSIDE.test(feature) ? 'inside' : SURFACE.test(feature) ? 'surface' : 'shell';

/** Whether segment `next` goes on where `at` ends, as the same kind of line. */
function continues({ lines, feature, tool, width, height }: Toolpath, at: number, next: number): boolean {
  return (
    feature.at(next) === feature.at(at) &&
    tool.at(next) === tool.at(at) &&
    width.at(next) === width.at(at) &&
    height.at(next) === height.at(at) &&
    lines.at(next * 4) === lines.at(at * 4 + 2) &&
    lines.at(next * 4 + 1) === lines.at(at * 4 + 3)
  );
}

/** Whether one line from the start of `first` to the end of `last` stays that close to every point between. */
function isStraight({ lines }: Toolpath, first: number, last: number, tolerance: number): boolean {
  const [x, y] = [lines.at(first * 4), lines.at(first * 4 + 1)];
  const [dx, dy] = [lines.at(last * 4 + 2) - x, lines.at(last * 4 + 3) - y];
  const length = Math.hypot(dx, dy);
  for (let i = first; i < last; i++) {
    const [px, py] = [lines.at(i * 4 + 2) - x, lines.at(i * 4 + 3) - y];
    const along = length > 0 ? (px * dx + py * dy) / length : 0;
    // A line that turns back would lose its end.
    if (along < -tolerance || along > length + tolerance) return false;
    const aside = length > 0 ? Math.abs(px * dy - py * dx) / length : Math.hypot(px, py);
    if (aside > tolerance) return false;
  }
  return true;
}

/** Joins the segments of a line that are nearly straight. */
function joined(path: Toolpath, tolerance: number): Toolpath {
  const out = emptyPath(path.features, path.truncated);
  for (const layer of path.layers) {
    const start = out.feature.length;
    const end = layer.start + layer.count;
    for (let i = layer.start; i < end; i++) {
      let last = i;
      while (
        last + 1 < end &&
        last - i < LONGEST_RUN &&
        continues(path, last, last + 1) &&
        isStraight(path, i, last + 1, tolerance)
      )
        last++;
      copySegment(out, path, i, last);
      i = last;
    }
    out.layers.push({ z: layer.z, start, count: out.feature.length - start });
  }
  return out;
}

/** How close lines run to be at the same place, in mm. Inside, they change their direction from layer to layer. */
const NEAR: Record<Kind, number> = { surface: 0, shell: 0.5, inside: 5 };
/** Squares of the grid each way. It repeats beyond that, which is further than plates reach. */
const GRID = 2048;
/** No line above within as many layers as one can stand for. */
const NONE = 255;

const squareAt = (x: number, y: number): number => (x & (GRID - 1)) * GRID + (y & (GRID - 1));

/** Lists the squares segment `at` runs through, about one per length of a square, and returns their number. */
function squaresOf({ lines }: Toolpath, at: number, size: number, squares: Int32Array): number {
  const [x, y] = [lines.at(at * 4) / size, lines.at(at * 4 + 1) / size];
  const [dx, dy] = [lines.at(at * 4 + 2) / size - x, lines.at(at * 4 + 3) / size - y];
  const count = Math.min(squares.length, Math.max(1, Math.ceil(Math.hypot(dx, dy))));
  for (let i = 0; i < count; i++) {
    const along = (i + 0.5) / count;
    squares[i] = squareAt(Math.floor(x + dx * along), Math.floor(y + dy * along));
  }
  return count;
}

/** The lowest layer with a line in this square or one beside it. */
function lowestNear(grid: Int32Array, square: number): number {
  const [x, y] = [Math.floor(square / GRID), square % GRID];
  let lowest = grid[square];
  for (let dx = -1; dx <= 1; dx++)
    for (let dy = -1; dy <= 1; dy++) lowest = Math.min(lowest, grid[squareAt(x + dx, y + dy)]);
  return lowest;
}

/** For each segment, how many layers further up there are lines of its kind again along all of it. */
function nextAbove(path: Toolpath, kinds: readonly Kind[]): Uint8Array {
  const above = new Uint8Array(path.feature.length).fill(NONE);
  const squares = new Int32Array(GRID * 2);
  for (const kind of ['shell', 'inside'] as const) {
    // From the top down: the lowest layer so far with a line in each square.
    const grid = new Int32Array(GRID * GRID).fill(path.layers.length + NONE);
    for (let index = path.layers.length - 1; index >= 0; index--) {
      const { start, count } = path.layers[index];
      for (let i = start; i < start + count; i++) {
        if (kinds[path.feature.at(i)] !== kind) continue;
        let next = index + 1;
        for (let at = squaresOf(path, i, NEAR[kind], squares) - 1; at >= 0; at--)
          if (grid[squares[at]] > next) next = Math.max(next, lowestNear(grid, squares[at]));
        above[i] = Math.min(NONE, next - index);
      }
      for (let i = start; i < start + count; i++) {
        if (kinds[path.feature.at(i)] !== kind) continue;
        for (let at = squaresOf(path, i, NEAR[kind], squares) - 1; at >= 0; at--) grid[squares[at]] = index;
      }
    }
  }
  return above;
}

/** How many layers follow layer `index` in its group of `step` layers. The last one of a group is drawn whole. */
const followedBy = (path: Toolpath, index: number, step: number): number =>
  Math.min(step - 1 - (index % step), path.layers.length - 1 - index);

/** So many layers of a kind can become one: a line is stored up to a certain height only. */
function mostOf(path: Toolpath, kinds: readonly Kind[], kind: Kind): number {
  let highest = 1;
  // Only of this kind: a few high bridges must not keep the walls from being merged.
  for (let i = 0; i < path.height.length; i++)
    if (kinds[path.feature.at(i)] === kind) highest = Math.max(highest, path.height.at(i));
  return Math.max(1, Math.floor(MAX_HUNDREDTHS / highest));
}

/** Draws every `step`th layer, as high as the ones it stands for, and with `ends` also the lines that end between. */
interface Thinning {
  step: number;
  ends: boolean;
  /** So many segments are left. */
  left: number;
}

/** All ways to thin a kind, the best first: a line that ends too low is better than a picture that stops. */
function thinningsOf(path: Toolpath, kinds: readonly Kind[], kind: Kind, above: Uint8Array): Thinning[] {
  const steps = Array.from({ length: mostOf(path, kinds, kind) }, (_, index) => index + 1);
  const all = [true, false].flatMap((ends) => steps.map((step): Thinning => ({ step, ends, left: 0 })));
  const ending = new Uint32Array(NONE + 2);
  path.layers.forEach(({ start, count }, index) => {
    ending.fill(0);
    for (let i = start; i < start + count; i++) if (kinds[path.feature.at(i)] === kind) ending[above[i]] += 1;
    // Now: how many have nothing above them for at least so many layers.
    for (let layers = NONE; layers > 0; layers--) ending[layers] += ending[layers + 1];
    for (const thinning of all) {
      const followed = followedBy(path, index, thinning.step);
      if (followed === 0 || thinning.ends) thinning.left += ending[followed + 1];
    }
  });
  return all;
}

/**
 * Draws fewer but higher layers: what lies inside first, then the walls. A wall stays closed that way, where leaving
 * out single lines would tear holes into it.
 */
function merged(path: Toolpath, maxSegments: number): Toolpath {
  const kinds = path.features.map(kindOf);
  const above = nextAbove(path, kinds);
  const surface = thinningsOf(path, kinds, 'surface', above)[0];
  const shells = thinningsOf(path, kinds, 'shell', above);
  const fitting = (all: Thinning[], room: number) => all.find(({ left }) => left <= room);
  // Room is kept for the inside, so a cut through a large print is not hollow.
  const shellRoom = maxSegments - surface.left;
  const shell =
    fitting(shells, shellRoom * 0.7) ??
    fitting(shells, shellRoom) ??
    // The picture ends early then, as late as possible.
    shells[shells.length - 1];
  const inside = fitting(thinningsOf(path, kinds, 'inside', above), shellRoom - shell.left);
  const thinnings: Record<Kind, Thinning | undefined> = { surface, shell, inside };

  const out = emptyPath(path.features, path.truncated);
  path.layers.forEach((layer, index) => {
    const start = out.feature.length;
    for (let i = layer.start; i < layer.start + layer.count; i++) {
      const thinning = thinnings[kinds[path.feature.at(i)]];
      if (!thinning) continue;
      const followed = followedBy(path, index, thinning.step);
      if (followed > 0 && !(thinning.ends && above[i] > followed)) continue;
      if (out.feature.length >= maxSegments) {
        out.truncated = true;
        break;
      }
      copySegment(out, path, i, i, (index % thinning.step) + 1);
    }
    out.layers.push({ z: layer.z, start, count: out.feature.length - start });
  });
  return out;
}

export function reduced(path: Toolpath, maxSegments: number): Toolpath {
  let result = path;
  for (const tolerance of TOLERANCES) {
    if (result.feature.length <= maxSegments) return result;
    result = joined(path, tolerance);
  }
  return result.feature.length <= maxSegments ? result : merged(result, maxSegments);
}
