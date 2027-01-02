// What a sliced file says about itself: how long, how much filament, which filaments, for which printer, a preview.
import { open } from 'node:fs/promises';
import { extname } from 'node:path';
import type { PlateType } from '../../shared/slicer/options';
import { parseBgcode } from './bgcode';
import { parseGcodeText } from './gcode';
import { parse3mf } from './threemf';

export interface SlicedFilament {
  /** Position in the file, starting at 0; the index of `materialMapping`. */
  index: number;
  type: string | null;
  color: string | null;
  grams: number | null;
}

export interface SlicedPlate {
  /** Starting at 1; files that are no 3MF have exactly plate 1. */
  plate: number;
  grams: number | null;
  durationSeconds: number | null;
  filaments: SlicedFilament[];
  /** Diameter of the nozzle it was sliced for; null: unknown, or several of different diameters. */
  nozzle: number | null;
  /** Build plate it was sliced for, as OrcaSlicer and Bambu Studio name it. */
  plateType: PlateType | null;
  /** PNG or JPEG. */
  preview: Buffer | null;
}

export interface SlicedFileInfo {
  plates: SlicedPlate[];
  /** As the slicer names the printer, for example `Bambu Lab A1 mini` or `MK4`. */
  printerModel: string | null;
}

export const EMPTY_PLATE: SlicedPlate = {
  plate: 1,
  grams: null,
  durationSeconds: null,
  filaments: [],
  nozzle: null,
  plateType: null,
  preview: null,
};

const unknown = (): SlicedFileInfo => ({ plates: [{ ...EMPTY_PLATE }], printerModel: null });

/** Slicers write their summary at the start or the end of a G-code file; the middle is never read. */
const HEAD_BYTES = 512 * 1024;
const TAIL_BYTES = 256 * 1024;

async function readEnds(path: string): Promise<string> {
  const handle = await open(path, 'r');
  try {
    const { size } = await handle.stat();
    const head = Buffer.alloc(Math.min(size, HEAD_BYTES));
    await handle.read(head, 0, head.length, 0);
    const tailStart = Math.max(head.length, size - TAIL_BYTES);
    const tail = Buffer.alloc(Math.max(0, size - tailStart));
    if (tail.length) await handle.read(tail, 0, tail.length, tailStart);
    if (tailStart === head.length) return Buffer.concat([head, tail]).toString('utf8');
    // The lines cut in two at the gap are left out: half a number would be a wrong one.
    return `${head.toString('utf8', 0, head.lastIndexOf('\n') + 1)}${tail.toString('utf8', tail.indexOf('\n') + 1)}`;
  } finally {
    await handle.close();
  }
}

/**
 * Reads the summary of a sliced file. Unknown values are null, never 0. Throws only when a `.3mf` is no readable
 * archive or unpacks to more than is allowed.
 */
export async function readSlicedFile(path: string, fileName: string): Promise<SlicedFileInfo> {
  const extension = extname(fileName).toLowerCase();
  if (extension === '.3mf') return parse3mf(path);
  if (extension === '.bgcode') return (await parseBgcode(path)) ?? unknown();
  return parseGcodeText(await readEnds(path));
}
