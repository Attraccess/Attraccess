// The normalizer of every value of every profile. Most values need none of their own: the manifest's type, converter
// and constraints say how to read them (`generic.ts`), and derived values are bound by name (`derive.ts`). Only values
// whose wire form needs more (a measurement whose device bounds narrow its constraints, an energy struct) are listed
// here. A new device type in the manifest therefore normalizes without backend code.
import type { ProfileDefinition, ProfileKey, ValueDefinition } from '../../../shared/profiles';
import { batteryChargeLevel, batteryPercent, batteryReplacementNeeded } from './battery';
import { levelValue, occupancyValue } from './binary';
import { derivedNormalizer } from './derive';
import { energyValue, milliToUnit } from './electrical';
import { genericNormalizer } from './generic';
import { humidityValue, temperatureValue } from './measurement';
import { booleanValue, type ValueNormalizer } from './values';

/** The values whose wire form needs a normalizer of its own. */
export const NORMALIZERS: Partial<Record<ProfileKey, Readonly<Record<string, ValueNormalizer>>>> = {
  onOff: { on: booleanValue },
  dimmable: { level: levelValue },
  contact: { closed: booleanValue },
  occupancy: { occupied: occupancyValue },
  temperature: { temperature: temperatureValue },
  humidity: { humidity: humidityValue },
  battery: { percent: batteryPercent, chargeLevel: batteryChargeLevel, replacementNeeded: batteryReplacementNeeded },
  electricalPower: { activePower: milliToUnit, voltage: milliToUnit, current: milliToUnit },
  electricalEnergy: {
    importedCumulative: energyValue,
    exportedCumulative: energyValue,
    importedPeriodic: energyValue,
    exportedPeriodic: energyValue,
  },
};

/** The normalizer of one value: its own, its derivation, or the generic one. */
export function normalizerFor(profile: ProfileDefinition, value: ValueDefinition): ValueNormalizer {
  const own = NORMALIZERS[profile.key];
  if (own && Object.hasOwn(own, value.key)) return own[value.key];
  return derivedNormalizer(value) ?? genericNormalizer(value, profile.values);
}

export { CUMULATIVE_ENERGY_STATE_KEYS, detectCounterEvent } from './energy-counter';
export type { EndpointActivity, NormalizeContext, Normalized, ReadingOf, ValueNormalizer } from './values';
