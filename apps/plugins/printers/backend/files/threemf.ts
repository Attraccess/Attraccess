// A sliced 3MF as Bambu Studio and OrcaSlicer write it: the plates that hold G-code, and what `slice_info.config`
// says about them.
import { asNumber } from '../drivers/shared/values';
import type { SlicedFileInfo, SlicedFilament, SlicedPlate } from './sliced-file';
import { readZipEntries } from './zip';

const LIMITS = { maxEntryBytes: 4 * 1024 * 1024, maxTotalBytes: 32 * 1024 * 1024 };
const PLATE_GCODE = /^Metadata\/plate_(\d+)\.gcode$/;
const PLATE_IMAGE = /^Metadata\/plate_(\d+)\.png$/;
const CONFIG = ['Metadata/slice_info.config', 'Metadata/project_settings.config'];

const attribute = (element: string, name: string): string | null =>
  new RegExp(`\\b${name}="([^"]*)"`).exec(element)?.[1] ?? null;

const plateMetadata = (block: string, key: string): string | null =>
  new RegExp(`<metadata\\s+key="${key}"\\s+value="([^"]*)"`).exec(block)?.[1] ?? null;

function readPlates(xml: string): Map<number, Omit<SlicedPlate, 'preview'>> {
  const plates = new Map<number, Omit<SlicedPlate, 'preview'>>();
  for (const [, block] of xml.matchAll(/<plate>([\s\S]*?)<\/plate>/g)) {
    const plate = asNumber(plateMetadata(block, 'index'));
    if (plate === null) continue;
    const filaments: SlicedFilament[] = [...block.matchAll(/<filament\s[^>]*>/g)].map(([element]) => ({
      // The file counts filaments from 1.
      index: (asNumber(attribute(element, 'id')) ?? 1) - 1,
      type: attribute(element, 'type'),
      color: attribute(element, 'color')?.slice(0, 7) ?? null,
      grams: asNumber(attribute(element, 'used_g')),
    }));
    plates.set(plate, {
      plate,
      grams: asNumber(plateMetadata(block, 'weight')) || null,
      durationSeconds: asNumber(plateMetadata(block, 'prediction')) || null,
      filaments,
    });
  }
  return plates;
}

function readPrinterModel(json: Buffer | undefined): string | null {
  if (!json) return null;
  try {
    const model: unknown = (JSON.parse(json.toString('utf8')) as Record<string, unknown>)['printer_model'];
    return typeof model === 'string' && model ? model.slice(0, 100) : null;
  } catch {
    return null;
  }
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
  // Only plates with G-code can be printed: a project file that was never sliced has none.
  const plates = [...gcodePlates]
    .sort((a, b) => a - b)
    .map((plate) => ({
      ...(sliced.get(plate) ?? { plate, grams: null, durationSeconds: null, filaments: [] }),
      preview: entries.get(`Metadata/plate_${plate}.png`) ?? null,
    }));
  return { plates, printerModel: readPrinterModel(entries.get(CONFIG[1])) };
}
