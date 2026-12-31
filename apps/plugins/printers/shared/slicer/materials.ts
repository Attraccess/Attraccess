// What the offered filaments say and which one a slice takes; the server and the editor answer the same.
import type { PlateType } from './options';
import { STRENGTH_SETTINGS, type FilamentSlot, type NozzleProfiles, type SliceChoices } from './types';

/** What a filament profile says. */
export interface MaterialProfile {
  /** Its values by option key, shown as defaults of "All settings". */
  defaults: Record<string, string>;
  /** Bed temperature per plate type, as far as the profile names one; 0: it does not go on that plate. */
  bed: Partial<Record<PlateType, number>>;
  maxNozzleTemperature: number | null;
}

/** A filament profile people may slice with. */
export interface OfferedFilament extends MaterialProfile {
  /** The same on every nozzle, so a choice outlives a change of the nozzle. */
  key: string;
  name: string;
  type: string | null;
  /** What a printer that reads its spools calls this filament. */
  filamentId: string | null;
}

/** PCTG prints like PETG, unlike the polycarbonates its name begins with. */
export const HIGH_TEMPERATURE = /^(ABS|ASA|PC(?!TG)|PA|PPS|PPA)/i;

/** Whether materials that need a hot chamber and ones that soften in it would be in one print. */
export const mixesTemperatures = (types: readonly (string | null | undefined)[]): boolean =>
  new Set(types.map((type) => HIGH_TEMPERATURE.test(type ?? ''))).size > 1;

type Loaded = Pick<FilamentSlot, 'type' | 'filamentId'>;
type Known = Pick<OfferedFilament, 'key' | 'name' | 'type' | 'filamentId'>;

const isSame = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** Whether the loaded filament can be sliced as this one; what does not say what it is takes any. */
const fits = (loaded: Loaded, filament: Known): boolean =>
  !loaded.type || isSame(filament.type, loaded.type) || isSame(filament.filamentId, loaded.filamentId);

/** The filaments that what a slot holds can be sliced as. */
export const filamentsFor = <T extends Known>(loaded: Loaded | null, filaments: readonly T[]): T[] =>
  loaded ? filaments.filter((filament) => fits(loaded, filament)) : [...filaments];

/** Whether what a slot holds can be sliced for. */
export const isOffered = (loaded: Loaded, filaments: readonly Known[]): boolean =>
  filaments.some((filament) => fits(loaded, filament));

const GENERIC = /^generic\s+/i;

/** The plainest of several alike: `Bambu PLA Basic` before `Bambu PLA Basic (high flow)`. */
const plainest = <T extends Known>(filaments: readonly T[]): T | undefined =>
  [...filaments].sort((a, b) => a.name.length - b.name.length)[0];

/**
 * The filament for what is loaded when nobody chose one: exactly that spool's, else the printer's usual one of its
 * type, else a generic one of its type, else any of its type. Null when none fits.
 */
export function proposedFilament<T extends Known>(
  loaded: Loaded | null,
  filaments: readonly T[],
  usual: readonly string[],
): T | null {
  const fitting = filamentsFor(loaded, filaments);
  const named = usual.map((key) => fitting.find((filament) => filament.key === key)).find((filament) => filament);
  return (
    plainest(fitting.filter((filament) => isSame(filament.filamentId, loaded?.filamentId))) ??
    named ??
    plainest(fitting.filter(({ name }) => GENERIC.test(name))) ??
    fitting[0] ??
    null
  );
}

type Offer<T> = { filaments: readonly T[]; usualFilaments: readonly string[] };

/** The filament of a changer's slot: the chosen one while it fits what is loaded, else the proposed one. */
export function filamentOf<T extends Known>(
  slot: FilamentSlot,
  choices: Pick<SliceChoices, 'filaments'>,
  { filaments, usualFilaments }: Offer<T>,
): T | null {
  const chosen = filamentsFor(slot, filaments).find(({ key }) => key === choices.filaments[String(slot.slot)]);
  return chosen ?? proposedFilament(slot, filaments, usualFilaments);
}

/**
 * The filament a plate is sliced in without a changer. The chosen one wins over what the spool says: nobody can load
 * another slot instead. Null when the printer names a material nothing offered fits: only a person can say what it
 * prints like.
 */
export function singleFilament<T extends Known>(
  spool: Loaded | null,
  chosen: string | undefined,
  { filaments, usualFilaments }: Offer<T>,
): T | null {
  return filaments.find(({ key }) => key === chosen) ?? proposedFilament(spool, filaments, usualFilaments);
}

/** Where a value of the materials on a plate has to hold for all of them: the lowest of their highest temperatures. */
export function nozzleLimit(profiles: readonly (MaterialProfile | null | undefined)[]): number | null {
  const limits = profiles.flatMap((profile) => profile?.maxNozzleTemperature ?? []);
  return limits.length ? Math.min(...limits) : null;
}

/** Key of the printing profile a slice uses: the chosen one, else that of the quality. */
export const processKeyOf = (
  { process, quality }: Pick<SliceChoices, 'process' | 'quality'>,
  qualities: NozzleProfiles['qualities'],
): string => process ?? qualities[quality];

/** Whether walls and infill are left as the printing profile has them. */
export const keepsProfileStrength = ({ process, profileStrength }: SliceChoices): boolean =>
  process !== null && profileStrength;

/**
 * The values a slice gets when nothing is changed in "All settings": the process profile's, with the walls and infill
 * of the strength, the kind of supports, and temperatures, flow and fans of the material on the chosen plate.
 */
export function shownDefaults(
  process: Record<string, string>,
  choices: SliceChoices,
  material: MaterialProfile | null | undefined,
  plate: PlateType,
): Record<string, string> {
  const strength = STRENGTH_SETTINGS[choices.strength];
  const bed = material?.bed[plate];
  return {
    // What the slicer does when a process profile says nothing about these.
    brim_type: 'auto_brim',
    fuzzy_skin: 'none',
    ...process,
    ...material?.defaults,
    ...(keepsProfileStrength(choices)
      ? {}
      : {
          wall_loops: String(strength.wall_loops),
          sparse_infill_density: String(strength.sparse_infill_density),
        }),
    support_type: 'tree(auto)',
    ...(bed === undefined ? {} : { bed_temperature: String(bed) }),
  };
}
