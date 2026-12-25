// The comments PrusaSlicer, OrcaSlicer, Bambu Studio and Cura write into G-code.
import { asNumber } from '../drivers/shared/values';
import type { SlicedFileInfo, SlicedFilament, SlicedPlate } from './sliced-file';

const MAX_PREVIEW_BYTES = 2 * 1024 * 1024;

const setting = (text: string, name: string): string | null => {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^;\\s*${escaped}\\s*[=:]\\s*(.+?)\\s*$`, 'im').exec(text)?.[1] ?? null;
};

/** `1d 2h 3m 4s` in seconds; null when nothing of it is there. */
export function parseDuration(text: string | null): number | null {
  if (!text) return null;
  const units: Record<string, number> = { d: 86_400, h: 3600, m: 60, s: 1 };
  let seconds = 0;
  let found = false;
  for (const [, amount, unit] of text.matchAll(/(\d+)\s*([dhms])/g)) {
    seconds += Number(amount) * units[unit];
    found = true;
  }
  return found ? seconds : null;
}

const list = (text: string | null): string[] => (text ? text.split(/[;,]/).map((item) => item.trim()) : []);

const sum = (values: (number | null)[]): number | null => {
  const known = values.filter((value): value is number => value !== null);
  return known.length ? Math.round(known.reduce((total, value) => total + value, 0) * 100) / 100 : null;
};

/** The largest `; thumbnail begin WxH` block, decoded. */
export function parseThumbnail(text: string): Buffer | null {
  let best: { area: number; data: string } | null = null;
  const pattern = /^; thumbnail(?:_[A-Z]+)? begin (\d+)x(\d+) \d+\r?\n([\s\S]*?)^; thumbnail(?:_[A-Z]+)? end/gm;
  for (const [, width, height, body] of text.matchAll(pattern)) {
    const area = Number(width) * Number(height);
    if (!best || area > best.area) best = { area, data: body.replace(/^;\s?/gm, '').replace(/\s+/g, '') };
  }
  if (!best) return null;
  const data = Buffer.from(best.data, 'base64');
  return data.length && data.length <= MAX_PREVIEW_BYTES ? data : null;
}

export function parseGcodeText(text: string): SlicedFileInfo {
  const gramsPerFilament = list(setting(text, 'filament used [g]') ?? setting(text, 'total filament weight [g]')).map(
    asNumber,
  );
  const types = list(setting(text, 'filament_type'));
  const colors = list(setting(text, 'filament_colour') ?? setting(text, 'extruder_colour'));
  const filaments: SlicedFilament[] = gramsPerFilament.map((grams, index) => ({
    index,
    type: types[index] || null,
    color: /^#[0-9a-f]{6}/i.test(colors[index] ?? '') ? colors[index].slice(0, 7) : null,
    grams,
  }));
  const duration =
    parseDuration(
      setting(text, 'estimated printing time (normal mode)') ??
        /total estimated time:\s*([^\n;]+)/i.exec(text)?.[1] ??
        setting(text, 'model printing time'),
    ) ?? asNumber(/^;TIME:(\d+)\s*$/m.exec(text)?.[1]);
  const plate: SlicedPlate = {
    plate: 1,
    grams: sum(gramsPerFilament) ?? asNumber(setting(text, 'total filament used [g]')),
    durationSeconds: duration,
    filaments,
    preview: parseThumbnail(text),
  };
  return { plates: [plate], printerModel: setting(text, 'printer_model') };
}
