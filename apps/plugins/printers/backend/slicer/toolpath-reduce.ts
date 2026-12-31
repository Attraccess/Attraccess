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

/** How many segments of a kind are left when only every `step`th layer is drawn, as high as the ones it stands for. */
function leftOf(path: Toolpath, kinds: readonly Kind[], kind: Kind, step: number): number {
  let left = 0;
  path.layers.forEach(({ start, count }, index) => {
    if (!standsFor(path, index, step)) return;
    for (let i = start; i < start + count; i++) if (kinds[path.feature.at(i)] === kind) left += 1;
  });
  return left;
}

/** The layers that layer `index` stands for: the last one of each group carries it. */
function standsFor(path: Toolpath, index: number, step: number): number {
  if ((index + 1) % step === 0) return step;
  return index === path.layers.length - 1 ? (index % step) + 1 : 0;
}

/** So many layers of a kind can become one: a line is stored up to a certain height only. */
function mostOf(path: Toolpath, kinds: readonly Kind[], kind: Kind): number {
  let highest = 1;
  // Only of this kind: a few high bridges must not keep the walls from being merged.
  for (let i = 0; i < path.height.length; i++)
    if (kinds[path.feature.at(i)] === kind) highest = Math.max(highest, path.height.at(i));
  return Math.max(1, Math.floor(MAX_HUNDREDTHS / highest));
}

/** The fewest layers one must stand for to fit; 0 when even the highest allowed lines are too many. */
function stepFor(path: Toolpath, kinds: readonly Kind[], kind: Kind, room: number): number {
  const most = mostOf(path, kinds, kind);
  for (let step = 1; step <= most; step++) if (leftOf(path, kinds, kind, step) <= room) return step;
  return 0;
}

/**
 * Draws fewer but higher layers: what lies inside first, then the walls. A wall stays closed that way, where leaving
 * out single lines would tear holes into it.
 */
function merged(path: Toolpath, maxSegments: number): Toolpath {
  const kinds = path.features.map(kindOf);
  const surfaces = leftOf(path, kinds, 'surface', 1);
  // Room is kept for the inside, so a cut through a large print is not hollow.
  const shellRoom = maxSegments - surfaces;
  const shell =
    stepFor(path, kinds, 'shell', shellRoom * 0.7) ||
    stepFor(path, kinds, 'shell', shellRoom) ||
    // The picture ends early then, as late as possible.
    mostOf(path, kinds, 'shell');
  const inside = stepFor(path, kinds, 'inside', shellRoom - leftOf(path, kinds, 'shell', shell));
  const steps: Record<Kind, number> = { surface: 1, shell, inside };

  const out = emptyPath(path.features, path.truncated);
  path.layers.forEach((layer, index) => {
    const start = out.feature.length;
    for (let i = layer.start; i < layer.start + layer.count; i++) {
      const step = steps[kinds[path.feature.at(i)]];
      const layers = step && standsFor(path, index, step);
      if (!layers) continue;
      if (out.feature.length >= maxSegments) {
        out.truncated = true;
        break;
      }
      copySegment(out, path, i, i, layers);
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
