// What the offered materials say and which one a slice takes; the server and the editor answer the same.
import { PLATE_TYPES, type PlateType } from './options';
import { STRENGTH_SETTINGS, type SliceChoices } from './types';

/** What one offered material's filament profile says. */
export interface MaterialProfile {
  /** Its values by option key, shown as defaults of "More options". */
  defaults: Record<string, string>;
  /** Bed temperature per plate type, as far as the profile names one; 0: it does not go on that plate. */
  bed: Partial<Record<PlateType, number>>;
  maxNozzleTemperature: number | null;
}

/** PCTG prints like PETG, unlike the polycarbonates its name begins with. */
export const HIGH_TEMPERATURE = /^(ABS|ASA|PC(?!TG)|PA|PPS|PPA)/i;

export interface OfferedMaterial {
  name: string;
  type: string | null;
}

const isOfType = (material: OfferedMaterial, type: string) =>
  (material.type ?? material.name).toLowerCase() === type.toLowerCase();

/** Whether what a slot holds can be sliced for; a slot that does not say what it holds takes any material. */
export const isOffered = (type: string | null, materials: readonly OfferedMaterial[]): boolean =>
  !type || materials.some((material) => isOfType(material, type));

/** The offered material for a slot of this type, else the chosen one, else the first. */
export function materialFor(type: string | null, chosen: string | null, materials: readonly OfferedMaterial[]): string {
  const names = materials.map((material) => material.name);
  const fits = (material: OfferedMaterial) => !!type && isOfType(material, type);
  const known = chosen && names.includes(chosen) ? chosen : null;
  if (known && (!type || fits(materials[names.indexOf(known)]))) return known;
  return materials.find(fits)?.name ?? known ?? names[0];
}

/** The material a plate is sliced in without a changer: the chosen one while it is offered, else that of the spool. */
export const singleMaterial = (
  spool: { type: string | null } | null,
  chosen: string | null,
  materials: readonly OfferedMaterial[],
): string =>
  chosen && materials.some(({ name }) => name === chosen) ? chosen : materialFor(spool?.type ?? null, null, materials);

/** Where a value of the materials on a plate has to hold for all of them: the lowest of their highest temperatures. */
export function nozzleLimit(profiles: readonly (MaterialProfile | undefined)[]): number | null {
  const limits = profiles.flatMap((profile) => profile?.maxNozzleTemperature ?? []);
  return limits.length ? Math.min(...limits) : null;
}

/**
 * The values a slice gets when nothing is changed in "More options": the process profile's, with the walls and infill
 * of the strength, the kind of supports, and temperatures, flow and fans of the material on the chosen plate.
 */
export function shownDefaults(
  process: Record<string, string>,
  choices: SliceChoices,
  material: MaterialProfile | undefined,
): Record<string, string> {
  const strength = STRENGTH_SETTINGS[choices.strength];
  const plate = String(choices.advanced['curr_bed_type'] ?? process['curr_bed_type'] ?? '');
  const bed = (PLATE_TYPES as readonly string[]).includes(plate) ? material?.bed[plate as PlateType] : undefined;
  return {
    // What the slicer does when a process profile says nothing about these.
    brim_type: 'auto_brim',
    fuzzy_skin: 'none',
    ...process,
    ...material?.defaults,
    wall_loops: String(strength.wall_loops),
    sparse_infill_density: String(strength.sparse_infill_density),
    support_type: 'tree(auto)',
    ...(bed === undefined ? {} : { bed_temperature: String(bed) }),
  };
}
