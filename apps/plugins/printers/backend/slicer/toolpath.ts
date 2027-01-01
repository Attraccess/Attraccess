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
  /** How wide and how high each segment was laid, in hundredths of a mm. */
  width: ReturnType<typeof byteList>;
  height: ReturnType<typeof byteList>;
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
/** More segments than this are not kept. */
const MAX_SEGMENTS = 4_000_000;
/** Feature numbers are stored in one byte. */
const MAX_FEATURES = 256;
/** Higher tool numbers unload or park; they are no filament. */
const MAX_TOOLS = 32;
/** An arc is drawn as straight lines that leave it by no more than this, in mm. */
const ARC_ERROR = 0.04;
const ARC_STEP = Math.PI / 12;
/** What a file without such comments was most likely printed with, in mm. */
const USUAL_WIDTH = 0.45;
const USUAL_HEIGHT = 0.2;
export const MAX_HUNDREDTHS = 255;

export const emptyPath = (features: string[] = [], truncated = false): Toolpath => ({
  layers: [],
  features,
  lines: floatList(),
  feature: byteList(),
  tool: byteList(),
  width: byteList(),
  height: byteList(),
  truncated,
});

const hundredths = (mm: number): number => Math.min(MAX_HUNDREDTHS, Math.max(1, Math.round(mm * 100)));

/** Repeats segment `at` of `from`, ending where segment `last` ends and `layers` times as high. */
export function copySegment(to: Toolpath, from: Toolpath, at: number, last = at, layers = 1): void {
  to.lines.push(from.lines.at(at * 4));
  to.lines.push(from.lines.at(at * 4 + 1));
  to.lines.push(from.lines.at(last * 4 + 2));
  to.lines.push(from.lines.at(last * 4 + 3));
  to.feature.push(from.feature.at(at));
  to.tool.push(from.tool.at(at));
  to.width.push(from.width.at(at));
  to.height.push(Math.min(MAX_HUNDREDTHS, from.height.at(at) * layers));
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
  private z = 0;
  private width = USUAL_WIDTH;
  private height = USUAL_HEIGHT;
  /** The file tells the height of its lines, so it is not taken from the distance of the layers. */
  private tellsHeight = false;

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
      this.path.layers.push({ z: this.z, start: this.path.feature.length, count: 0 });
    else if (comment === 'FLUSH_START') this.flushing = true;
    else if (comment === 'FLUSH_END') this.flushing = false;
    else this.detail(comment);
  }

  private detail(comment: string): void {
    const z = /^(?:Z_HEIGHT:|Z:)\s*([\d.]+)/.exec(comment);
    if (z) return this.layerAt(Number(z[1]));
    const size = /^(LINE_WIDTH|WIDTH|LAYER_HEIGHT|HEIGHT):\s*([\d.]+)/.exec(comment);
    if (size) {
      const value = Number(size[2]);
      if (!(value > 0)) return;
      if (size[1].endsWith('WIDTH')) this.width = value;
      else {
        this.height = value;
        this.tellsHeight = true;
      }
      return;
    }
    const type = /^(?:FEATURE:|TYPE:)\s*(.+)$/.exec(comment);
    if (!type) return;
    this.feature = this.featureOf(type[1]);
    this.inTower = TOWER.test(type[1]);
  }

  private layerAt(z: number): void {
    const { layers } = this.path;
    const layer = layers.at(-1);
    if (layer) layer.z = z;
    this.z = z;
    if (this.tellsHeight) return;
    const below = layers.at(-2)?.z ?? 0;
    if (z - below > 0.01 && z - below <= 1) this.height = z - below;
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
    const radius = Math.hypot(i, j);
    const widest = 2 * Math.acos(Math.max(0, 1 - ARC_ERROR / Math.max(radius, ARC_ERROR)));
    const steps = Math.max(1, Math.ceil(Math.abs(sweep) / Math.min(ARC_STEP, widest)));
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
    const { lines, feature, tool, width, height } = this.path;
    for (const value of [fromX, fromY, toX, toY]) lines.push(value);
    feature.push(this.feature);
    tool.push(this.tool);
    width.push(hundredths(this.width));
    height.push(hundredths(this.height));
    layer.count += 1;
  }
}

export function readToolpath(gcode: Buffer, maxSegments = MAX_SEGMENTS): ToolpathSummary {
  const reader = new GcodeReader(maxSegments);
  for (const line of linesOf(gcode)) reader.line(line);
  const { path, tower, used, waste } = reader;
  return { toolpath: path, tower, wasteShare: used > 0 ? waste / used : 0 };
}

/** Header length, JSON header, then Float32 lines and one byte each of feature, tool, width and height. */
export function serializeToolpath(path: Toolpath): Buffer {
  const { layers, features, truncated } = path;
  let header = JSON.stringify({ layers, features, segments: path.feature.length, truncated });
  header += ' '.repeat((4 - (Buffer.byteLength(header) % 4)) % 4);
  const length = Buffer.alloc(4);
  length.writeUInt32LE(Buffer.byteLength(header));
  const perSegment = [path.lines, path.feature, path.tool, path.width, path.height];
  return Buffer.concat([length, Buffer.from(header), ...perSegment.map((list) => list.bytes())]);
}
