// A sliced 3MF as Bambu Studio and OrcaSlicer write it: the plates that hold G-code, and what `slice_info.config`
// says about them.
import { asNumber } from '../drivers/shared/values';
import {
  believableGrams,
  believableSeconds,
  hexColor,
  isFilamentIndex,
  materialType,
  MAX_LINE_LENGTH,
  MAX_PLATES,
  modelName,
  nozzleDiameter,
  plateType,
} from './limits';
import type { SlicedFileInfo, SlicedPlate } from './sliced-file';
import { readZipEntries } from './zip';

const LIMITS = { maxEntryBytes: 4 * 1024 * 1024, maxTotalBytes: 32 * 1024 * 1024 };
const PLATE_GCODE = /^Metadata\/plate_([1-9]\d{0,2})\.gcode$/;
const PLATE_IMAGE = /^Metadata\/plate_[1-9]\d{0,2}\.png$/;
const CONFIG = ['Metadata/slice_info.config', 'Metadata/project_settings.config'];

type PlateSummary = Omit<SlicedPlate, 'preview' | 'nozzle' | 'plateType'>;

const attribute = (tag: string, name: string): string | null =>
  new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? null;

/** One `<plate>` element from its opening to its closing tag. */
function readPlate(block: string): PlateSummary | null {
  const values = new Map<string, string>();
  const filaments = new Map<number, SlicedPlate['filaments'][number]>();
  for (let start = block.indexOf('<'); start >= 0; start = block.indexOf('<', start + 1)) {
    const name = /^<(metadata|filament)\s/.exec(block.slice(start, start + 10))?.[1];
    if (!name) continue;
    const end = block.indexOf('>', start);
    if (end < 0) break;
    const tag = block.slice(start, Math.min(end, start + MAX_LINE_LENGTH));
    if (name === 'metadata') {
      const key = attribute(tag, 'key');
      if (key && ['index', 'weight', 'prediction'].includes(key)) values.set(key, attribute(tag, 'value') ?? '');
    } else {
      // The file counts filaments from 1.
      const index = (asNumber(attribute(tag, 'id')) ?? 1) - 1;
      if (isFilamentIndex(index))
        filaments.set(index, {
          index,
          type: materialType(attribute(tag, 'type')),
          color: hexColor(attribute(tag, 'color')),
          grams: believableGrams(asNumber(attribute(tag, 'used_g'))),
        });
    }
    start = end;
  }
  const plate = asNumber(values.get('index'));
  if (plate === null) return null;
  return {
    plate,
    grams: believableGrams(asNumber(values.get('weight'))),
    durationSeconds: believableSeconds(asNumber(values.get('prediction'))),
    filaments: [...filaments.values()],
  };
}

function readPlates(xml: string): Map<number, PlateSummary> {
  const plates = new Map<number, PlateSummary>();
  let start = xml.indexOf('<plate>');
  for (let count = 0; start >= 0 && count < MAX_PLATES; count += 1) {
    const end = xml.indexOf('</plate>', start);
    if (end < 0) break;
    const plate = readPlate(xml.slice(start, end));
    if (plate) plates.set(plate.plate, plate);
    start = xml.indexOf('<plate>', end);
  }
  return plates;
}

/** What the settings of the whole file say. */
function readProject(json: Buffer | undefined) {
  let settings: Record<string, unknown> = {};
  try {
    settings = (JSON.parse(json?.toString('utf8') ?? '{}') ?? {}) as Record<string, unknown>;
  } catch {
    // Then nothing of it is known.
  }
  const { printer_model: model, nozzle_diameter: nozzles, curr_bed_type: plate } = settings;
  return {
    printerModel: typeof model === 'string' ? modelName(model) : null,
    nozzle: nozzleDiameter(Array.isArray(nozzles) ? nozzles.map(String) : []),
    plateType: plateType(plate),
  };
}

export async function parse3mf(path: string): Promise<SlicedFileInfo> {
  const gcodePlates = new Set<number>();
  const entries = await readZipEntries(
    path,
    (name) => {
      const gcode = PLATE_GCODE.exec(name);
      if (gcode) gcodePlates.add(Number(gcode[1]));
      return CONFIG.includes(name) || PLATE_IMAGE.test(name);
    },
    LIMITS,
  );
  const sliced = readPlates(entries.get(CONFIG[0])?.toString('utf8') ?? '');
  const { printerModel, nozzle, plateType: bed } = readProject(entries.get(CONFIG[1]));
  // Only plates with G-code can be printed: a project file that was never sliced has none.
  const plates = [...gcodePlates]
    .sort((a, b) => a - b)
    .slice(0, MAX_PLATES)
    .map((plate) => ({
      ...(sliced.get(plate) ?? { plate, grams: null, durationSeconds: null, filaments: [] }),
      nozzle,
      plateType: bed,
      preview: entries.get(`Metadata/plate_${plate}.png`) ?? null,
    }));
  return { plates, printerModel };
}
