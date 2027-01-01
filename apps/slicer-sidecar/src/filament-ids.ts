// The number a Bambu Lab printer reports for a spool (`GFA01` is PLA Matte). OrcaSlicer's filament profiles have ids of
// their own; the printers' are in the list of colours that comes with the profiles, and in the profiles' setting ids.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const CATALOGUE = 'BBL/filament/filaments_color_codes.json';
const FILAMENT_ID = /^GF[A-Z]\d{2}$/;
const SETTING_ID = /^GFS([A-Z]\d{2})(_\d+)?$/;

const normal = (name: string) => name.toLowerCase().replace(/[^a-z0-9+]/g, '');
/** The name without the printer it is for. */
export const baseName = (name: string): string => name.split(' @')[0];

export interface FilamentIds {
  byName: ReadonlyMap<string, string>;
  known: ReadonlySet<string>;
}

export async function readFilamentIds(profiles: string): Promise<FilamentIds> {
  const byName = new Map<string, string>();
  try {
    const { data } = JSON.parse(await readFile(join(profiles, CATALOGUE), 'utf8')) as { data?: unknown };
    for (const entry of Array.isArray(data) ? data : []) {
      const { fila_id: id, fila_type: type } = (entry ?? {}) as Record<string, unknown>;
      if (typeof id === 'string' && FILAMENT_ID.test(id) && typeof type === 'string')
        byName.set(normal(`Bambu ${type}`), id);
    }
  } catch {
    // Without the list the setting ids have to do.
  }
  return { byName, known: new Set(byName.values()) };
}

/** Null when no printer reports this filament. */
export function filamentIdOf(
  profile: { name: string; filament_id?: unknown; setting_id?: unknown },
  { byName, known }: FilamentIds,
): string | null {
  const listed = byName.get(normal(baseName(profile.name)));
  if (listed) return listed;
  const own = typeof profile.filament_id === 'string' && FILAMENT_ID.test(profile.filament_id);
  if (own) return profile.filament_id as string;
  const setting = typeof profile.setting_id === 'string' ? SETTING_ID.exec(profile.setting_id) : null;
  const id = setting && `GF${setting[1]}`;
  // Some setting ids are those of another filament.
  return id && !known.has(id) ? id : null;
}
