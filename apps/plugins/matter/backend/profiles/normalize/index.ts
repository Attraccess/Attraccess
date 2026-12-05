// The normalizer of every value of every profile, bound to the catalogue by profile and value key. The type makes a
// new profile without normalizers a compile error; a test checks every catalogue value has one.
import type { ProfileKey } from '../../../shared/profiles';
import { batteryChargeLevel, batteryPercent, batteryReplacementNeeded } from './battery';
import { levelValue, occupancyValue, reachableValue } from './binary';
import { energyValue, milliToUnit } from './electrical';
import { healthStateValue, valueQualityValue } from './health';
import { humidityValue, temperatureValue } from './measurement';
import { booleanValue, type ValueNormalizer } from './values';

export const NORMALIZERS: Record<ProfileKey, Readonly<Record<string, ValueNormalizer>>> = {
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
  reachability: { reachable: reachableValue },
  health: { state: healthStateValue, valueQuality: valueQualityValue },
};

export { CUMULATIVE_ENERGY_STATE_KEYS, detectCounterEvent } from './energy-counter';
export type { NormalizeContext, Normalized, ReadingOf, ValueNormalizer } from './values';
