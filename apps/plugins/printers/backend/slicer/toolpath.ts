// The extrusion lines of a sliced file, layer by layer, for the preview; and what the checks and figures need of them.
import type { Rect } from '../../shared/slicer/geometry';
import { linesOf } from './mesh/lines';
import { byteList, floatList } from './mesh/number-list';

export interface Toolpath {
  /** Heights of the layers and where their segments lie. */
  layers: { z: number; start: number; count: number }[];
  features: string[];
  /** x1, y1, x2, y2 per segment. */
  lines: ReturnType<typeof floatList>;
  feature: ReturnType<typeof byteList>;
  tool: ReturnType<typeof byteList>;
  /** Too long to keep whole: the picture stops, the figures count everything. */
  truncated: boolean;
}

export interface ToolpathSummary {
  toolpath: Toolpath;
  /** Where the prime tower was printed, or null without one. */
  tower: Rect | null;
  /** Share of the extruded filament that went into the prime tower and into flushing. */
  wasteShare: number;
}

const TOWER = /prime tower|wipe tower/i;
const OUTER = /outer|external/i;
/** More segments than this are not kept. */
const MAX_SEGMENTS = 4_000_000;
/** Feature numbers are stored in one byte. */
const MAX_FEATURES = 256;
/** Higher tool numbers unload or park; they are no filament. */
const MAX_TOOLS = 32;
const ARC_STEP = Math.PI / 12;

const emptyPath = (features: string[] = [], truncated = false): Toolpath => ({
  layers: [],
  features,
  lines: floatList(),
  feature: byteList(),
  tool: byteList(),
  truncated,
});

function addSegment(path: Toolpath, ends: readonly number[], feature: number, tool: number): void {
  for (const value of ends) path.lines.push(value);
  path.feature.push(feature);
  path.tool.push(tool);
}

const word = (line: string, letter: string): number | null => {
  const at = line.indexOf(` ${letter}`);
  if (at < 0) return null;
  const value = Number.parseFloat(line.slice(at + 2));
  return Number.isFinite(value) ? value : null;
};

const grown = (rect: Rect | null, x: number, y: number): Rect => ({
  minX: Math.min(rect?.minX ?? x, x),
  minY: Math.min(rect?.minY ?? y, y),
  maxX: Math.max(rect?.maxX ?? x, x),
  maxY: Math.max(rect?.maxY ?? y, y),
});

class GcodeReader {
  readonly path = emptyPath();
  tower: Rect | null = null;
  used = 0;
  waste = 0;
  private x = 0;
  private y = 0;
  private e = 0;
  private relative = false;
  private tool = 0;
  private feature = 0;
  private inTower = false;
  private flushing = false;
  private height = 0;

  constructor(private readonly maxSegments: number) {}

  line(line: string): void {
    if (line.startsWith(';')) return this.comment(line.slice(1).trim());
    const command = line.split(/[\s;]/, 1)[0];
    if (/^G[0123]$/.test(command)) this.move(command, line.split(';', 1)[0]);
    else if (command === 'M82' || command === 'M83') this.relative = command === 'M83';
    else if (command === 'G92') this.e = word(line, 'E') ?? this.e;
    else if (/^T\d+$/.test(command)) {
      const tool = Number(command.slice(1));
      if (tool < MAX_TOOLS) this.tool = tool;
    }
  }

  private comment(comment: string): void {
    if (comment === 'CHANGE_LAYER' || comment === 'LAYER_CHANGE')
      this.path.layers.push({ z: this.height, start: this.path.feature.length, count: 0 });
    else if (comment === 'FLUSH_START') this.flushing = true;
    else if (comment === 'FLUSH_END') this.flushing = false;
    else this.detail(comment);
  }

  private detail(comment: string): void {
    const height = /^(?:Z_HEIGHT:|Z:)\s*([\d.]+)/.exec(comment);
    if (height) {
      this.height = Number(height[1]);
      const layer = this.path.layers.at(-1);
      if (layer) layer.z = this.height;
      return;
    }
    const type = /^(?:FEATURE:|TYPE:)\s*(.+)$/.exec(comment);
    if (!type) return;
    this.feature = this.featureOf(type[1]);
    this.inTower = TOWER.test(type[1]);
  }

  private featureOf(name: string): number {
    const { features } = this.path;
    const known = features.indexOf(name);
    if (known >= 0) return known;
    return features.length < MAX_FEATURES ? features.push(name) - 1 : 0;
  }

  private move(command: string, code: string): void {
    const toX = word(code, 'X') ?? this.x;
    const toY = word(code, 'Y') ?? this.y;
    if (this.extrude(word(code, 'E'))) {
      const i = word(code, 'I');
      const j = word(code, 'J');
      const arc = (command === 'G2' || command === 'G3') && i !== null && j !== null;
      if (arc) this.arc(command === 'G2', toX, toY, i, j);
      else if (toX !== this.x || toY !== this.y) this.segment(this.x, this.y, toX, toY);
    }
    this.x = toX;
    this.y = toY;
  }

  /** Counts what the move extrudes; false when it extrudes nothing. */
  private extrude(e: number | null): boolean {
    if (e === null) return false;
    const amount = this.relative ? e : e - this.e;
    this.e += amount;
    if (amount <= 0) return false;
    this.used += amount;
    if (this.inTower || this.flushing) this.waste += amount;
    return true;
  }

  private arc(clockwise: boolean, toX: number, toY: number, i: number, j: number): void {
    const cx = this.x + i;
    const cy = this.y + j;
    const from = Math.atan2(this.y - cy, this.x - cx);
    let sweep = Math.atan2(toY - cy, toX - cx) - from;
    if (clockwise && sweep >= -1e-9) sweep -= 2 * Math.PI;
    if (!clockwise && sweep <= 1e-9) sweep += 2 * Math.PI;
    const steps = Math.max(1, Math.ceil(Math.abs(sweep) / ARC_STEP));
    const radius = Math.hypot(i, j);
    let [px, py] = [this.x, this.y];
    for (let step = 1; step <= steps; step++) {
      const angle = from + (sweep * step) / steps;
      const nx = step === steps ? toX : cx + radius * Math.cos(angle);
      const ny = step === steps ? toY : cy + radius * Math.sin(angle);
      this.segment(px, py, nx, ny);
      [px, py] = [nx, ny];
    }
  }

  private segment(fromX: number, fromY: number, toX: number, toY: number): void {
    const layer = this.path.layers.at(-1);
    if (!layer) return;
    if (this.inTower) this.tower = grown(grown(this.tower, fromX, fromY), toX, toY);
    if (this.path.feature.length >= this.maxSegments) {
      this.path.truncated = true;
      return;
    }
    addSegment(this.path, [fromX, fromY, toX, toY], this.feature, this.tool);
    layer.count += 1;
  }
}

export function readToolpath(gcode: Buffer, maxSegments = MAX_SEGMENTS): ToolpathSummary {
  const reader = new GcodeReader(maxSegments);
  for (const line of linesOf(gcode)) reader.line(line);
  const { path, tower, used, waste } = reader;
  return { toolpath: path, tower, wasteShare: used > 0 ? waste / used : 0 };
}

/** Whether segment `next` goes on where `at` ends, as the same kind of line. */
function continues({ lines, feature, tool }: Toolpath, at: number, next: number): boolean {
  return (
    feature.at(next) === feature.at(at) &&
    tool.at(next) === tool.at(at) &&
    lines.at(next * 4) === lines.at(at * 4 + 2) &&
    lines.at(next * 4 + 1) === lines.at(at * 4 + 3)
  );
}

/** Joins segments that are shorter than `step` with the next one of the same line. */
function thinned(path: Toolpath, step: number): Toolpath {
  const out = emptyPath(path.features, path.truncated);
  const { lines } = path;
  for (const layer of path.layers) {
    const start = out.feature.length;
    const end = layer.start + layer.count;
    for (let i = layer.start; i < end; i++) {
      const [x1, y1] = [lines.at(i * 4), lines.at(i * 4 + 1)];
      const isShort = (j: number) => Math.hypot(lines.at(j * 4 + 2) - x1, lines.at(j * 4 + 3) - y1) < step;
      let last = i;
      while (last + 1 < end && isShort(last) && continues(path, last, last + 1)) last++;
      const ends = [x1, y1, lines.at(last * 4 + 2), lines.at(last * 4 + 3)];
      addSegment(out, ends, path.feature.at(i), path.tool.at(i));
      i = last;
    }
    out.layers.push({ z: layer.z, start, count: out.feature.length - start });
  }
  return out;
}

/** Every so many segments, so that at most `maxSegments` are left: the outer walls before what lies inside. */
function sparse(path: Toolpath, maxSegments: number): Toolpath {
  const isOuter = path.features.map((name) => OUTER.test(name));
  let walls = 0;
  for (let i = 0; i < path.feature.length; i++) if (isOuter[path.feature.at(i)]) walls += 1;
  const wallStride = Math.max(1, Math.ceil(walls / maxSegments));
  const room = maxSegments - Math.ceil(walls / wallStride);
  const insideStride = room > 0 ? Math.max(1, Math.ceil((path.feature.length - walls) / room)) : Infinity;
  const seen = { wall: 0, inside: 0 };
  const keep = (segment: number): boolean =>
    isOuter[path.feature.at(segment)] ? seen.wall++ % wallStride === 0 : room > 0 && seen.inside++ % insideStride === 0;
  const out = emptyPath(path.features, path.truncated);
  for (const layer of path.layers) {
    const start = out.feature.length;
    for (let i = layer.start; i < layer.start + layer.count; i++) {
      if (!keep(i)) continue;
      const ends = [0, 1, 2, 3].map((offset) => path.lines.at(i * 4 + offset));
      addSegment(out, ends, path.feature.at(i), path.tool.at(i));
    }
    out.layers.push({ z: layer.z, start, count: out.feature.length - start });
  }
  return out;
}

/** Keeps the picture within what a browser draws: coarser lines, and at last only some of them. */
export function reduced(path: Toolpath, maxSegments: number): Toolpath {
  let result = path;
  for (const step of [0.5, 1, 2, 4]) {
    if (result.feature.length <= maxSegments) return result;
    result = thinned(path, step);
  }
  return result.feature.length <= maxSegments ? result : sparse(result, maxSegments);
}

/** Header length, JSON header, then Float32 lines, Uint8 features and Uint8 tools. */
export function serializeToolpath(path: Toolpath): Buffer {
  const { layers, features, truncated } = path;
  let header = JSON.stringify({ layers, features, segments: path.feature.length, truncated });
  header += ' '.repeat((4 - (Buffer.byteLength(header) % 4)) % 4);
  const length = Buffer.alloc(4);
  length.writeUInt32LE(Buffer.byteLength(header));
  return Buffer.concat([length, Buffer.from(header), path.lines.bytes(), path.feature.bytes(), path.tool.bytes()]);
}
