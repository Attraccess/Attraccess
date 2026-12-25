// The extrusion lines of a sliced file, layer by layer, for the preview; and what the checks and figures need of them.
import type { Rect } from '../../shared/slicer/geometry';

export interface Toolpath {
  /** Heights of the layers and where their segments lie. */
  layers: { z: number; start: number; count: number }[];
  features: string[];
  /** x1, y1, x2, y2 per segment. */
  lines: number[];
  feature: number[];
  tool: number[];
}

export interface ToolpathSummary {
  toolpath: Toolpath;
  /** Where the prime tower was printed, or null without one. */
  tower: Rect | null;
  /** Share of the extruded filament that went into the prime tower and into flushing. */
  wasteShare: number;
}

const TOWER = /prime tower|wipe tower/i;
/** More segments than this are not kept: the figures stay right, the picture stops. */
const MAX_SEGMENTS = 4_000_000;
const ARC_STEP = Math.PI / 12;

const word = (line: string, letter: string): number | null => {
  const at = line.indexOf(` ${letter}`);
  if (at < 0) return null;
  const value = Number.parseFloat(line.slice(at + 2));
  return Number.isFinite(value) ? value : null;
};

function* linesOf(gcode: Buffer): Generator<string> {
  let start = 0;
  while (start < gcode.length) {
    let end = gcode.indexOf(10, start);
    if (end < 0) end = gcode.length;
    yield gcode.toString('utf8', start, end).trim();
    start = end + 1;
  }
}

export function readToolpath(gcode: Buffer): ToolpathSummary {
  const path: Toolpath = { layers: [], features: [], lines: [], feature: [], tool: [] };
  let x = 0;
  let y = 0;
  let e = 0;
  let relative = false;
  let tool = 0;
  let feature = 0;
  let tower: Rect | null = null;
  let inTower = false;
  let flushing = false;
  let used = 0;
  let waste = 0;
  let layerHeight = 0;

  const featureOf = (name: string) => {
    const known = path.features.indexOf(name);
    return known < 0 ? path.features.push(name) - 1 : known;
  };
  const segment = (fromX: number, fromY: number, toX: number, toY: number) => {
    const layer = path.layers[path.layers.length - 1];
    if (!layer || path.feature.length >= MAX_SEGMENTS) return;
    path.lines.push(fromX, fromY, toX, toY);
    path.feature.push(feature);
    path.tool.push(tool);
    layer.count += 1;
    if (inTower) {
      tower ??= { minX: toX, minY: toY, maxX: toX, maxY: toY };
      for (const [px, py] of [
        [fromX, fromY],
        [toX, toY],
      ]) {
        tower.minX = Math.min(tower.minX, px);
        tower.minY = Math.min(tower.minY, py);
        tower.maxX = Math.max(tower.maxX, px);
        tower.maxY = Math.max(tower.maxY, py);
      }
    }
  };

  for (const line of linesOf(gcode)) {
    if (line.startsWith(';')) {
      const comment = line.slice(1).trim();
      if (comment === 'CHANGE_LAYER' || comment === 'LAYER_CHANGE') {
        path.layers.push({ z: layerHeight, start: path.feature.length, count: 0 });
        continue;
      }
      const height = /^(?:Z_HEIGHT:|Z:)\s*([\d.]+)/.exec(comment);
      if (height) {
        layerHeight = Number(height[1]);
        const layer = path.layers[path.layers.length - 1];
        if (layer) layer.z = layerHeight;
        continue;
      }
      const type = /^(?:FEATURE:|TYPE:)\s*(.+)$/.exec(comment);
      if (type) {
        feature = featureOf(type[1]);
        inTower = TOWER.test(type[1]);
      } else if (comment === 'FLUSH_START') flushing = true;
      else if (comment === 'FLUSH_END') flushing = false;
      continue;
    }
    const command = line.split(/[\s;]/, 1)[0];
    if (command === 'M82' || command === 'M83') relative = command === 'M83';
    else if (command === 'G92') e = word(line, 'E') ?? e;
    else if (/^T\d+$/.test(command)) {
      const next = Number(command.slice(1));
      // Higher numbers unload or park; they are no filament.
      if (next < 32) tool = next;
    } else if (command === 'G0' || command === 'G1' || command === 'G2' || command === 'G3') {
      const code = line.split(';', 1)[0];
      const toX = word(code, 'X') ?? x;
      const toY = word(code, 'Y') ?? y;
      const nextE = word(code, 'E');
      const amount = nextE === null ? 0 : relative ? nextE : nextE - e;
      if (nextE !== null) e = relative ? e + nextE : nextE;
      if (amount > 0) {
        used += amount;
        if (inTower || flushing) waste += amount;
      }
      const i = word(code, 'I');
      const j = word(code, 'J');
      if (amount > 0 && (command === 'G2' || command === 'G3') && i !== null && j !== null) {
        const cx = x + i;
        const cy = y + j;
        const from = Math.atan2(y - cy, x - cx);
        let sweep = Math.atan2(toY - cy, toX - cx) - from;
        if (command === 'G2' && sweep >= -1e-9) sweep -= 2 * Math.PI;
        if (command === 'G3' && sweep <= 1e-9) sweep += 2 * Math.PI;
        const steps = Math.max(1, Math.ceil(Math.abs(sweep) / ARC_STEP));
        const radius = Math.hypot(i, j);
        let px = x;
        let py = y;
        for (let step = 1; step <= steps; step++) {
          const angle = from + (sweep * step) / steps;
          const nx = step === steps ? toX : cx + radius * Math.cos(angle);
          const ny = step === steps ? toY : cy + radius * Math.sin(angle);
          segment(px, py, nx, ny);
          px = nx;
          py = ny;
        }
      } else if (amount > 0 && (toX !== x || toY !== y)) segment(x, y, toX, toY);
      x = toX;
      y = toY;
    }
  }
  return { toolpath: path, tower, wasteShare: used > 0 ? waste / used : 0 };
}

/** Joins segments that are shorter than `step` with the next one of the same line. */
function thinned(path: Toolpath, step: number): Toolpath {
  const out: Toolpath = { layers: [], features: path.features, lines: [], feature: [], tool: [] };
  const { lines, feature, tool } = path;
  for (const layer of path.layers) {
    const start = out.feature.length;
    const end = layer.start + layer.count;
    for (let i = layer.start; i < end; i++) {
      const [x1, y1] = [lines[i * 4], lines[i * 4 + 1]];
      let j = i;
      while (
        j + 1 < end &&
        Math.hypot(lines[j * 4 + 2] - x1, lines[j * 4 + 3] - y1) < step &&
        feature[j + 1] === feature[i] &&
        tool[j + 1] === tool[i] &&
        lines[(j + 1) * 4] === lines[j * 4 + 2] &&
        lines[(j + 1) * 4 + 1] === lines[j * 4 + 3]
      )
        j++;
      out.lines.push(x1, y1, lines[j * 4 + 2], lines[j * 4 + 3]);
      out.feature.push(feature[i]);
      out.tool.push(tool[i]);
      i = j;
    }
    out.layers.push({ z: layer.z, start, count: out.feature.length - start });
  }
  return out;
}

/** Keeps the picture within what a browser draws: coarser lines, and at last only the outer walls inside. */
export function reduced(path: Toolpath, maxSegments: number): Toolpath {
  let result = path;
  for (const step of [0.5, 1, 2, 4]) {
    if (result.feature.length <= maxSegments) return result;
    result = thinned(path, step);
  }
  const stride = Math.ceil(result.feature.length / maxSegments);
  if (stride <= 1) return result;
  const out: Toolpath = { layers: [], features: result.features, lines: [], feature: [], tool: [] };
  for (const layer of result.layers) {
    const start = out.feature.length;
    for (let i = layer.start; i < layer.start + layer.count; i++) {
      const outer = /outer|external/i.test(result.features[result.feature[i]] ?? '');
      if (!outer && i % stride !== 0) continue;
      out.lines.push(...result.lines.slice(i * 4, i * 4 + 4));
      out.feature.push(result.feature[i]);
      out.tool.push(result.tool[i]);
    }
    out.layers.push({ z: layer.z, start, count: out.feature.length - start });
  }
  return out;
}

/** Header length, JSON header, then Float32 lines, Uint8 features and Uint8 tools. */
export function serializeToolpath(path: Toolpath): Buffer {
  let header = JSON.stringify({ layers: path.layers, features: path.features, segments: path.feature.length });
  header += ' '.repeat((4 - (Buffer.byteLength(header) % 4)) % 4);
  const length = Buffer.alloc(4);
  length.writeUInt32LE(Buffer.byteLength(header));
  const lines = Float32Array.from(path.lines);
  return Buffer.concat([
    length,
    Buffer.from(header),
    Buffer.from(lines.buffer),
    Buffer.from(Uint8Array.from(path.feature).buffer),
    Buffer.from(Uint8Array.from(path.tool).buffer),
  ]);
}
