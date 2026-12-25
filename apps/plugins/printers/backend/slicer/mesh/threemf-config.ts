// What the slicers write next to the 3MF core: which extruder an object and its parts use, and the colours.
import { tags } from './xml';

export interface ObjectConfig {
  extruder: number | null;
  name: string | null;
  /** Bambu Studio and OrcaSlicer: by the id of the part (the component's object). */
  parts: Map<string, { extruder: number | null; skip: boolean }>;
  /** PrusaSlicer: by ranges of triangles. */
  volumes: { first: number; last: number; extruder: number | null; skip: boolean }[];
}

const number = (value: string | undefined): number | null => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};

/** `Metadata/model_settings.config` (Bambu, Orca) or `Metadata/Slic3r_PE_model.config` (Prusa), by object id. */
export function readObjectConfig(xml: string): Map<string, ObjectConfig> {
  const objects = new Map<string, ObjectConfig>();
  let object: ObjectConfig | null = null;
  let scope: { extruder: number | null; skip: boolean; name?: string | null } | null = null;
  for (const tag of tags(xml)) {
    const { name, attributes, closing, selfClosing } = tag;
    if (name === 'object') {
      object = closing ? null : { extruder: null, name: null, parts: new Map(), volumes: [] };
      if (object) objects.set(attributes['id'], object);
      scope = null;
    } else if (name === 'part' || name === 'volume') {
      if (closing || !object) {
        scope = null;
        continue;
      }
      const subtype = attributes['subtype'];
      const part = { extruder: null, skip: !!subtype && subtype !== 'normal_part' };
      if (name === 'part') object.parts.set(attributes['id'], part);
      else
        object.volumes.push(
          Object.assign(part, { first: Number(attributes['firstid']), last: Number(attributes['lastid']) }),
        );
      scope = selfClosing ? null : part;
    } else if (name === 'metadata' && object) {
      const { key, value } = attributes;
      if (key === 'extruder') {
        if (scope) scope.extruder = number(value);
        else object.extruder = number(value);
      } else if (key === 'name' && !scope) object.name = value ?? null;
      else if (key === 'volume_type' && scope && value !== 'ModelPart') scope.skip = true;
    }
  }
  return objects;
}

const HEX = /^#[0-9a-f]{6}/i;

/** The colour of each extruder, from the project settings of Bambu Studio/Orca or PrusaSlicer. */
export function readFilamentColours(projectSettings: string | null, prusaConfig: string | null): string[] {
  let colours: unknown = null;
  if (projectSettings) {
    try {
      colours = (JSON.parse(projectSettings) as Record<string, unknown>)['filament_colour'];
    } catch {
      colours = null;
    }
  }
  if (!Array.isArray(colours) && prusaConfig) {
    const line = (key: string) => new RegExp(`^;\\s*${key}\\s*=\\s*(.+)$`, 'm').exec(prusaConfig)?.[1];
    // PrusaSlicer leaves the extruder colour empty where the filament's colour counts.
    const extruder = (line('extruder_colour') ?? '').split(';');
    const filament = (line('filament_colour') ?? '').split(';');
    colours = filament.map((colour, index) => (HEX.test(extruder[index] ?? '') ? extruder[index] : colour));
  }
  return Array.isArray(colours)
    ? colours.map((colour) => (typeof colour === 'string' && HEX.test(colour) ? colour.slice(0, 7).toUpperCase() : ''))
    : [];
}
