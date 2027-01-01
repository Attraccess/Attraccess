// The comments PrusaSlicer, OrcaSlicer, Bambu Studio and Cura write into G-code. Read line by line in one pass: the
// text comes from a person and is parsed in the API process.
import { asNumber } from '../drivers/shared/values';
import {
  believableGrams,
  believableSeconds,
  hexColor,
  materialType,
  MAX_FILAMENTS,
  MAX_LINE_LENGTH,
  MAX_PREVIEW_BYTES,
  modelName,
  nozzleDiameter,
  plateType,
} from './limits';
import type { SlicedFileInfo, SlicedFilament } from './sliced-file';

const TOTAL_TIME = 'total estimated time';
const SETTINGS: ReadonlySet<string> = new Set([
  'filament used [g]',
  'total filament weight [g]',
  'total filament used [g]',
  'filament_type',
  'filament_colour',
  'extruder_colour',
  'estimated printing time (normal mode)',
  'model printing time',
  TOTAL_TIME,
  'time',
  'printer_model',
  'nozzle_diameter',
  'curr_bed_type',
]);

/** `1d 2h 3m 4s` in seconds; null when nothing of it is there. */
export function parseDuration(text: string | null): number | null {
  if (!text) return null;
  const units: Record<string, number> = { d: 86_400, h: 3600, m: 60, s: 1 };
  let seconds = 0;
  let found = false;
  for (const [, amount, unit] of text.slice(0, 200).matchAll(/(\d+)\s*([dhms])/g)) {
    seconds += Number(amount) * units[unit];
    found = true;
  }
  return found ? seconds : null;
}

/** Calls `visit` with every line that is not too long, and where it starts and the next one begins. */
function eachLine(text: string, visit: (line: string, start: number, next: number) => void): void {
  for (let start = 0; start < text.length;) {
    const newline = text.indexOf('\n', start);
    const end = newline < 0 ? text.length : newline;
    if (end - start <= MAX_LINE_LENGTH) visit(text.slice(start, end), start, end + 1);
    start = end + 1;
  }
}

/** The first value of each setting in `text`; `commented`: every setting stands behind a `;`, as in G-code. */
function readSettings(text: string, commented: boolean): Map<string, string> {
  const found = new Map<string, string>();
  const keep = (name: string, value: string) => {
    if (value && !found.has(name)) found.set(name, value);
  };
  eachLine(text, (line) => {
    if (commented && !line.startsWith(';')) return;
    const separator = line.search(/[=:]/);
    if (separator < 0) return;
    const name = line
      .slice(commented ? 1 : 0, separator)
      .trim()
      .toLowerCase();
    if (!SETTINGS.has(name)) return;
    const value = line.slice(separator + 1).trim();
    keep(name, value);
    // Bambu Studio: `; model printing time: 1h 2m; total estimated time: 1h 5m`.
    if (name === 'model printing time')
      for (const part of value.split(';')) {
        const [key, time = ''] = part.split(':', 2);
        if (key.trim().toLowerCase() === TOTAL_TIME) keep(TOTAL_TIME, time.trim());
      }
  });
  return found;
}

/** The largest `; thumbnail begin WxH` block a browser can show (PNG or JPEG, not QOI), decoded. */
export function parseThumbnail(text: string): Buffer | null {
  let best: { area: number; start: number; end: number } | null = null;
  let current: { area: number; start: number } | null = null;
  eachLine(text, (line, start, next) => {
    if (!line.startsWith('; thumbnail')) return;
    const begin = /^; thumbnail(?:_(?:PNG|JPG))? begin (\d+)x(\d+) \d+/.exec(line);
    if (begin) current = { area: Number(begin[1]) * Number(begin[2]), start: next };
    else if (current && / end\s*$/.test(line)) {
      if (!best || current.area > best.area) best = { ...current, end: start };
      current = null;
    }
  });
  const block = best as { start: number; end: number } | null;
  if (!block) return null;
  const data = Buffer.from(text.slice(block.start, block.end).replace(/[;\s]/g, ''), 'base64');
  return data.length && data.length <= MAX_PREVIEW_BYTES ? data : null;
}

const list = (text: string | undefined): string[] => (text ? text.split(/[;,]/).map((item) => item.trim()) : []);

/** Unknown as soon as one part is: a partial sum would look like the whole weight. */
function totalGrams(items: string[]): number | null {
  const values = items.filter((item) => item !== '').map(asNumber);
  if (values.some((value) => value === null || value < 0)) return null;
  return believableGrams(Math.round(values.reduce<number>((total, value) => total + (value ?? 0), 0) * 100) / 100);
}

/** `commented` is false for the metadata of binary G-code, which holds the settings without the leading `;`. */
export function parseGcodeText(text: string, commented = true): SlicedFileInfo {
  const settings = readSettings(text, commented);
  const weights = list(settings.get('filament used [g]') ?? settings.get('total filament weight [g]'));
  const types = list(settings.get('filament_type'));
  const colors = list(settings.get('filament_colour') ?? settings.get('extruder_colour'));
  const grams = totalGrams(weights);
  const filaments: SlicedFilament[] = weights
    .slice(0, MAX_FILAMENTS)
    .map((weight, index) => ({
      index,
      type: materialType(types[index] ?? null),
      color: hexColor(colors[index] ?? null),
      grams: believableGrams(asNumber(weight)),
      unused: asNumber(weight) === 0,
    }))
    // The slicer lists all filaments of the printer; those with a weight of 0 beside others are not printed with.
    .filter(({ unused }) => !unused || grams === null)
    .map(({ index, type, color, grams: used }) => ({ index, type, color, grams: used }));
  const seconds =
    parseDuration(
      settings.get('estimated printing time (normal mode)') ??
        settings.get(TOTAL_TIME) ??
        settings.get('model printing time') ??
        null,
    ) ?? asNumber(settings.get('time'));
  const printerModel = modelName(settings.get('printer_model') ?? null);
  // OrcaSlicer names a plate for every printer, also for those that have only one.
  const hasPlates = /^bambu/i.test(printerModel ?? '');
  return {
    plates: [
      {
        plate: 1,
        grams: grams ?? believableGrams(asNumber(settings.get('total filament used [g]'))),
        durationSeconds: believableSeconds(seconds),
        filaments,
        nozzle: nozzleDiameter(list(settings.get('nozzle_diameter'))),
        plateType: hasPlates ? plateType(settings.get('curr_bed_type')) : null,
        preview: commented ? parseThumbnail(text) : null,
      },
    ],
    printerModel,
  };
}
