// The standard profile catalogue, in its fixed precedence order: actuators, sensors, battery, energy, reachability,
// health; by profile key inside a group. Matching returns profiles in this order, and the first one that describes
// the endpoint rather than its node is the endpoint's primary profile.
import { DIMMABLE_PROFILE, ON_OFF_PROFILE } from './actuators';
import { HEALTH_PROFILE, REACHABILITY_PROFILE } from './node';
import { BATTERY_PROFILE, ELECTRICAL_ENERGY_PROFILE, ELECTRICAL_POWER_PROFILE } from './power';
import { CONTACT_PROFILE, HUMIDITY_PROFILE, OCCUPANCY_PROFILE, TEMPERATURE_PROFILE } from './sensors';
import { PROFILE_GROUPS, PROFILE_KEYS, type ProfileDefinition, type ProfileGroup, type ProfileKey } from './types';

const DEFINITIONS: Record<ProfileKey, ProfileDefinition> = {
  onOff: ON_OFF_PROFILE,
  dimmable: DIMMABLE_PROFILE,
  contact: CONTACT_PROFILE,
  occupancy: OCCUPANCY_PROFILE,
  temperature: TEMPERATURE_PROFILE,
  humidity: HUMIDITY_PROFILE,
  battery: BATTERY_PROFILE,
  electricalPower: ELECTRICAL_POWER_PROFILE,
  electricalEnergy: ELECTRICAL_ENERGY_PROFILE,
  reachability: REACHABILITY_PROFILE,
  health: HEALTH_PROFILE,
};

const groupRank = (group: ProfileGroup) => PROFILE_GROUPS.indexOf(group);

/** Compares two profiles by precedence: group order first, then profile key. */
export function comparePrecedence(a: ProfileDefinition, b: ProfileDefinition): number {
  if (a.group !== b.group) return groupRank(a.group) - groupRank(b.group);
  if (a.key === b.key) return 0;
  return a.key < b.key ? -1 : 1;
}

/** Every profile, in precedence order. */
export const PROFILE_CATALOGUE: readonly ProfileDefinition[] = PROFILE_KEYS.map((key) => DEFINITIONS[key]).sort(
  comparePrecedence,
);

export const profileDefinition = (key: ProfileKey): ProfileDefinition => DEFINITIONS[key];

export const isProfileKey = (key: string): key is ProfileKey => (PROFILE_KEYS as readonly string[]).includes(key);

/** Groups describing the node rather than what the endpoint does: never an endpoint's primary profile. */
export const NODE_LEVEL_GROUPS: readonly ProfileGroup[] = ['reachability', 'health'];

/**
 * The values the stored `profile` column (the primary profile) can hold. `lock` and `bridge_aggregator` keep their
 * behaviour from before the catalogue (the lock's detailed profile is ATT-1005); `generic` is an endpoint without a
 * standard profile.
 */
export const PRIMARY_PROFILES = [
  'onOff',
  'dimmable',
  'contact',
  'occupancy',
  'temperature',
  'humidity',
  'battery',
  'electricalPower',
  'electricalEnergy',
  'lock',
  'bridge_aggregator',
  'generic',
] as const satisfies readonly (ProfileKey | 'lock' | 'bridge_aggregator' | 'generic')[];
export type PrimaryProfile = (typeof PRIMARY_PROFILES)[number];

/**
 * Primary profile keys stored before the catalogue. Rows keep them until the next reconciliation re-derives the
 * profile; reads translate them, so the UI never meets a key it cannot label.
 */
export const LEGACY_PRIMARY_PROFILES: Readonly<Record<string, PrimaryProfile>> = {
  on_off_actuator: 'onOff',
  dimmable_actuator: 'dimmable',
  contact_sensor: 'contact',
  occupancy_sensor: 'occupancy',
  power_meter: 'electricalPower',
};

/** A stored primary profile as the API returns it: legacy keys translated, unknown keys as `generic`. */
export function primaryProfileOf(stored: string): PrimaryProfile {
  if ((PRIMARY_PROFILES as readonly string[]).includes(stored)) return stored as PrimaryProfile;
  return Object.hasOwn(LEGACY_PRIMARY_PROFILES, stored) ? LEGACY_PRIMARY_PROFILES[stored] : 'generic';
}
