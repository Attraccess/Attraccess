// What the slicers write next to the 3MF core: which extruder an object and its parts use, and the colours.
import { tags } from './xml';

interface PartConfig {
  extruder: number | null;
  /** Not printed itself: a modifier, a negative part or a support blocker. */
  skip: boolean;
  /** Changes settings where it overlaps the others, such as the extruder. */
  modifier: boolean;
}

export interface ObjectConfig {
  extruder: number | null;
  name: string | null;
  /** Bambu Studio and OrcaSlicer: by the id of the part (the component's object). */
  parts: Map<string, PartConfig>;
  /** PrusaSlicer: by ranges of triangles. */
  volumes: (PartConfig & { first: number; last: number })[];
}

const number = (value: string | undefined): number | null => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};

/** One `metadata` line of an object, or of the part it stands in. */
function readMetadata(object: ObjectConfig, part: PartConfig | null, key: string, value: string | undefined): void {
  if (key === 'extruder') (part ?? object).extruder = number(value);
  else if (key === 'name' && !part) object.name = value ?? null;
  else if (key === 'volume_type' && part) {
    part.skip = value !== 'ModelPart';
    part.modifier = value === 'ParameterModifier';
  }
}

function readPart(object: ObjectConfig, name: string, attributes: Record<string, string>): PartConfig {
  const subtype = attributes['subtype'];
  const part = {
    extruder: null,
    skip: !!subtype && subtype !== 'normal_part',
    modifier: subtype === 'modifier_part',
    first: Number(attributes['firstid']),
    last: Number(attributes['lastid']),
  };
  if (name === 'part') object.parts.set(attributes['id'], part);
  else object.volumes.push(part);
  return part;
}

/** `Metadata/model_settings.config` (Bambu, Orca) or `Metadata/Slic3r_PE_model.config` (Prusa), by object id. */
export function readObjectConfig(xml: string): Map<string, ObjectConfig> {
  const objects = new Map<string, ObjectConfig>();
  let object: ObjectConfig | null = null;
  let part: PartConfig | null = null;
  for (const { name, attributes, closing, selfClosing } of tags(xml)) {
    if (name === 'object') {
      part = null;
      object = closing ? null : { extruder: null, name: null, parts: new Map(), volumes: [] };
      if (object) objects.set(attributes['id'], object);
    } else if (!object) continue;
    else if (name === 'part' || name === 'volume') {
      const opened = closing ? null : readPart(object, name, attributes);
      part = selfClosing ? null : opened;
    } else if (name === 'metadata') readMetadata(object, part, attributes['key'], attributes['value']);
  }
  return objects;
}

/** Whether a modifier prints a region of the object in another colour. */
export const recolors = ({ extruder, parts, volumes }: ObjectConfig): boolean =>
  [...parts.values(), ...volumes].some(
    (part) => part.modifier && part.extruder !== null && part.extruder !== (extruder ?? 1),
  );

/** Whether the file changes the colour at a height, as the slicers note it: their colour changes and tool changes. */
export function changesColorByLayer(xml: string | null): boolean {
  for (const { name, attributes } of tags(xml ?? ''))
    if ((name === 'layer' || name === 'code') && (attributes['type'] === '0' || attributes['type'] === '2'))
      return true;
  return false;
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
