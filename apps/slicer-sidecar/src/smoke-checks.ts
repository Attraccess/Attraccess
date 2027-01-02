// What the smoke test expects of a sliced file: every cube is printed where it stands and with its own filament.
import { CUBE_SIZE, type Cube } from './testing/cube';

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** The outer wall runs half a line width inside the object. */
const TOLERANCE = 0.5;

const word = (line: string, letter: string): number | undefined => {
  const value = new RegExp(`\\s${letter}(-?[\\d.]+)`).exec(line)?.[1];
  return value === undefined ? undefined : Number(value);
};

function extend(box: Box | undefined, x: number, y: number): Box {
  if (!box) return { minX: x, minY: y, maxX: x, maxY: y };
  return {
    minX: Math.min(box.minX, x),
    minY: Math.min(box.minY, y),
    maxX: Math.max(box.maxX, x),
    maxY: Math.max(box.maxY, y),
  };
}

/** What each filament (from 1) encloses with outer walls. Reads G-code with relative extrusion. */
export function outerWalls(gcode: string): Map<number, Box> {
  const boxes = new Map<number, Box>();
  let [x, y, filament, inWall] = [0, 0, 1, false];
  for (const line of gcode.split('\n')) {
    const feature = /^; ?(?:FEATURE|TYPE): ?(.+?)\s*$/.exec(line)?.[1];
    if (feature) inWall = feature === 'Outer wall';
    const tool = /^T(\d+)\b/.exec(line)?.[1];
    // Higher numbers unload or park; they are no filament.
    if (tool && Number(tool) < 32) filament = Number(tool) + 1;
    if (!/^G[0-3] /.test(line)) continue;
    const move = line.split(';', 1)[0];
    const [fromX, fromY] = [x, y];
    x = word(move, 'X') ?? x;
    y = word(move, 'Y') ?? y;
    if (!inWall || (word(move, 'E') ?? 0) <= 0) continue;
    boxes.set(filament, extend(extend(boxes.get(filament), fromX, fromY), x, y));
  }
  return boxes;
}

/** Grams per filament (from 1) of a Bambu file's slice_info.config. */
export function filamentGrams(sliceInfo: string): Map<number, number> {
  const grams = new Map<number, number>();
  for (const [tag] of sliceInfo.matchAll(/<filament\s[^>]*>/g)) {
    const id = /\bid="(\d+)"/.exec(tag)?.[1];
    const used = /\bused_g="([\d.]+)"/.exec(tag)?.[1];
    if (id && used) grams.set(Number(id), Number(used));
  }
  return grams;
}

/** Throws when a cube is not printed where it stands, or not with its filament. One cube per filament. */
export function checkCubes(gcode: string, cubes: readonly Cube[]): void {
  const boxes = outerWalls(gcode);
  if (boxes.size !== cubes.length) throw new Error(`${boxes.size} filaments print outer walls, not ${cubes.length}.`);
  for (const { x, y, extruder } of cubes) {
    const box = boxes.get(extruder);
    const expected = { minX: x, minY: y, maxX: x + CUBE_SIZE, maxY: y + CUBE_SIZE };
    const sides = Object.keys(expected) as (keyof Box)[];
    if (!box || sides.some((side) => Math.abs(box[side] - expected[side]) > TOLERANCE))
      throw new Error(
        `The cube of filament ${extruder} is at ${JSON.stringify(box)}, not at ${JSON.stringify(expected)}.`,
      );
  }
}

/** Throws when the file does not list grams for each filament. */
export function checkGrams(sliceInfo: string, cubes: readonly Cube[]): void {
  const grams = filamentGrams(sliceInfo);
  for (const { extruder } of cubes)
    if (!((grams.get(extruder) ?? 0) > 0)) throw new Error(`No grams are listed for filament ${extruder}.`);
}
