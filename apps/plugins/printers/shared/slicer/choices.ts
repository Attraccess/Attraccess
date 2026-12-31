// Changes of choices that touch others: what no longer fits is let go, and the page says which.
import type { PlateType } from './options';
import type { NozzleProfiles, SliceChoices, SlicerContext } from './types';

/** Options that are about walls and infill, which a printing profile brings along. */
const STRENGTH_OPTIONS = ['wall_loops', 'sparse_infill_density'];

const without = (values: SliceChoices['advanced'], keys: readonly string[]) =>
  Object.fromEntries(Object.entries(values).filter(([key]) => !keys.includes(key)));

/** Another printing profile, with its own walls and infill until the person changes them; null: from the quality. */
export const withProcess = (choices: SliceChoices, process: string | null): SliceChoices => ({
  ...choices,
  process,
  profileStrength: process !== null,
  advanced: process === null ? choices.advanced : without(choices.advanced, STRENGTH_OPTIONS),
});

/** What a change of the nozzle takes away. */
export interface Dropped {
  process: string | null;
  filaments: string[];
}

export const NOTHING_DROPPED: Dropped = { process: null, filaments: [] };

export const isAnythingDropped = ({ process, filaments }: Dropped): boolean => process !== null || filaments.length > 0;

/**
 * The choices on another nozzle, without the profiles that do not go with it. Settings out of its range stay: other
 * printers share them, and the page names those this one leaves out.
 */
export function withNozzle(
  choices: SliceChoices,
  nozzle: string,
  profiles: Pick<NozzleProfiles, 'processes' | 'filaments'>,
): { choices: SliceChoices; dropped: Dropped } {
  const keeps = Object.entries(choices.filaments).filter(([, key]) =>
    profiles.filaments.some((filament) => filament.key === key),
  );
  const process = profiles.processes.some(({ key }) => key === choices.process) ? choices.process : null;
  return {
    choices: {
      ...choices,
      nozzle,
      process,
      profileStrength: process !== null && choices.profileStrength,
      filaments: Object.fromEntries(keeps),
    },
    dropped: {
      process: process === choices.process ? null : choices.process,
      filaments: [...new Set(Object.values(choices.filaments))].filter(
        (key) => !keeps.some(([, kept]) => kept === key),
      ),
    },
  };
}

type Offer = Pick<SlicerContext, 'nozzles' | 'nozzle' | 'mountedNozzle' | 'plates' | 'plate'>;

/** The nozzle that is meant: the chosen one, else the one that is mounted, else the usual one. */
export const shownNozzle = ({ nozzle }: Pick<SliceChoices, 'nozzle'>, offer: Offer): string =>
  nozzle ?? offer.mountedNozzle ?? offer.nozzle;

export const shownPlate = ({ plate }: Pick<SliceChoices, 'plate'>, offer: Offer): PlateType => plate ?? offer.plate;

/** Names what the page only proposes, so that the server slices for what the person saw. */
export const pinned = (choices: SliceChoices, offer: Offer): SliceChoices => ({
  ...choices,
  nozzle: shownNozzle(choices, offer),
  plate: shownPlate(choices, offer),
});
