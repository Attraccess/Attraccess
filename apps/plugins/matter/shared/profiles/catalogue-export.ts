import { COMMAND_AVAILABILITY_RULES, type CommandAvailabilityRule } from './capability-state';
import type { CommandDefinition, ProfileDefinition } from './types';

/** A profile of the catalogue export: the definition, with the availability rules on each command. */
export type CatalogueProfile = Omit<ProfileDefinition, 'commands'> & {
  commands: readonly (CommandDefinition & { availabilityRules: readonly CommandAvailabilityRule[] })[];
};

/** The catalogue as `GET /matter/profiles` returns it: each definition with its command rules. */
export function catalogueExport(catalogue: readonly ProfileDefinition[]): CatalogueProfile[] {
  return catalogue.map((profile) => ({
    ...profile,
    commands: profile.commands.map((command) => ({ ...command, availabilityRules: COMMAND_AVAILABILITY_RULES })),
  }));
}
