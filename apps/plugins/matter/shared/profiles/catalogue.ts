// The standard profile catalogue, in its fixed precedence order: actuators, sensors, battery, energy, reachability,
// health; by profile key inside a group. Matching returns profiles in this order, and the first one that describes
// the endpoint rather than its node is the endpoint's primary profile.
import { DIMMABLE_PROFILE, ON_OFF_PROFILE } from './actuators';
import { COLOR_LIGHT_PROFILE } from './color-light';
import { WINDOW_COVERING_PROFILE } from './covering';
import {
  AIR_QUALITY_PROFILE,
  CO2_PROFILE,
  FLOW_PROFILE,
  ILLUMINANCE_PROFILE,
  PM10_PROFILE,
  PM1_PROFILE,
  PM25_PROFILE,
  PRESSURE_PROFILE,
  TVOC_PROFILE,
} from './environment';
import { DOOR_LOCK_PROFILE } from './lock';
import { HEALTH_PROFILE, REACHABILITY_PROFILE } from './node';
import { BATTERY_PROFILE, ELECTRICAL_ENERGY_PROFILE, ELECTRICAL_POWER_PROFILE } from './power';
import { FREEZE_PROFILE, LEAK_PROFILE, RAIN_PROFILE, SMOKE_CO_ALARM_PROFILE } from './safety';
import { CONTACT_PROFILE, HUMIDITY_PROFILE, OCCUPANCY_PROFILE, TEMPERATURE_PROFILE } from './sensors';
import { PROFILE_GROUPS, PROFILE_KEYS, type ProfileDefinition, type ProfileGroup, type ProfileKey } from './types';
import { FAN_PROFILE, VALVE_PROFILE } from './valve-fan';

/** Every device type, once. A new one is a definition here, its translations and, where needed, a converter. */
const DEFINITIONS: Record<ProfileKey, ProfileDefinition> = {
  onOff: ON_OFF_PROFILE,
  dimmable: DIMMABLE_PROFILE,
  doorLock: DOOR_LOCK_PROFILE,
  windowCovering: WINDOW_COVERING_PROFILE,
  colorLight: COLOR_LIGHT_PROFILE,
  valve: VALVE_PROFILE,
  fan: FAN_PROFILE,
  contact: CONTACT_PROFILE,
  occupancy: OCCUPANCY_PROFILE,
  temperature: TEMPERATURE_PROFILE,
  humidity: HUMIDITY_PROFILE,
  smokeCoAlarm: SMOKE_CO_ALARM_PROFILE,
  leak: LEAK_PROFILE,
  rain: RAIN_PROFILE,
  freeze: FREEZE_PROFILE,
  airQuality: AIR_QUALITY_PROFILE,
  co2: CO2_PROFILE,
  pm1: PM1_PROFILE,
  pm25: PM25_PROFILE,
  pm10: PM10_PROFILE,
  tvoc: TVOC_PROFILE,
  illuminance: ILLUMINANCE_PROFILE,
  pressure: PRESSURE_PROFILE,
  flow: FLOW_PROFILE,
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
 * The values the stored `profile` column (the primary profile) can hold: every endpoint-level profile, `lock` (an
 * endpoint with a Door Lock cluster, the label from before the lock profile), `bridge_aggregator` and `generic` (an
 * endpoint without a standard profile).
 */
export const PRIMARY_PROFILES = [
  ...PROFILE_KEYS.filter(
    (key): key is Exclude<ProfileKey, 'reachability' | 'health'> => key !== 'reachability' && key !== 'health',
  ),
  'lock',
  'bridge_aggregator',
  'generic',
] as const;
export type PrimaryProfile = Exclude<ProfileKey, 'reachability' | 'health'> | 'lock' | 'bridge_aggregator' | 'generic';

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
