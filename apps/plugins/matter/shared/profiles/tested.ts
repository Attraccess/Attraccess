// Products Attraccess tested on real hardware with a profile. Informational only:
// an untested product with the standard clusters gets the same profiles and is fully usable.
import { COMMAND_AVAILABILITY_RULES, type CommandAvailabilityRule, type TestedStatus } from './capability-state';
import type { CommandDefinition, ProfileDefinition, ProfileKey } from './types';

export interface TestedProduct {
  vendorId: number;
  productId: number;
  profileKey: ProfileKey;
}

export const TESTED_BY_ATTRACCESS: readonly TestedProduct[] = [
  // WAGO Home Relay 6A Wi-Fi (2757-1109), firmware 3.0.0 (ATT-1014).
  { vendorId: 0x1534, productId: 0x1109, profileKey: 'onOff' },
];

/** A profile of the catalogue export, with the products Attraccess tested it with (the `tested` source). */
export type CatalogueProfile = Omit<ProfileDefinition, 'commands'> & {
  commands: readonly (CommandDefinition & { availabilityRules: readonly CommandAvailabilityRule[] })[];
  testedByAttraccess: readonly { vendorId: number; productId: number }[];
};

/** The catalogue as `GET /matter/profiles` returns it: each definition with its tested products and command rules. */
export function catalogueExport(
  catalogue: readonly ProfileDefinition[],
  list: readonly TestedProduct[] = TESTED_BY_ATTRACCESS,
): CatalogueProfile[] {
  return catalogue.map((profile) => ({
    ...profile,
    commands: profile.commands.map((command) => ({ ...command, availabilityRules: COMMAND_AVAILABILITY_RULES })),
    testedByAttraccess: list
      .filter((entry) => entry.profileKey === profile.key)
      .map(({ vendorId, productId }) => ({ vendorId, productId })),
  }));
}

export function testedStatus(
  vendorId: number | null,
  productId: number | null,
  profileKey: ProfileKey,
  list: readonly TestedProduct[] = TESTED_BY_ATTRACCESS,
): TestedStatus {
  const tested = list.some(
    (entry) => entry.vendorId === vendorId && entry.productId === productId && entry.profileKey === profileKey,
  );
  return tested ? 'tested_by_attraccess' : 'not_tested';
}
