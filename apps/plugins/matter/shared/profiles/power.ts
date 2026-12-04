// Battery and standardized electrical measurement profiles. Read-only: they offer no commands.
import { DEVICE_TYPE } from './clusters';
import type { ProfileDefinition, ValueDefinition, VariantDefinition } from './types';

/**
 * Power Source with the `battery` feature. The percentage is optional in the specification and arrives in half-percent
 * steps; the charge level and the replacement flag are mandatory with the feature and are kept as separate values: an
 * unknown percentage never falls back to the level.
 */
export const BATTERY_PROFILE: ProfileDefinition = {
  key: 'battery',
  group: 'battery',
  labelKey: 'profiles.battery.label',
  descriptionKey: 'profiles.battery.description',
  clusters: { required: ['powerSource'], anyOf: [] },
  requiredFeatures: { cluster: 'powerSource', features: ['battery'] },
  understoodFeatures: { powerSource: ['battery', 'rechargeable', 'replaceable'] },
  variants: [],
  values: [
    {
      key: 'percent',
      type: 'number',
      unit: '%',
      labelKey: 'profiles.battery.values.percent',
      sources: [{ cluster: 'powerSource', attribute: 'batPercentRemaining' }],
      presence: 'expected',
      constraints: { min: 0, max: 100, step: 0.5 },
    },
    {
      key: 'chargeLevel',
      type: 'enum',
      unit: null,
      labelKey: 'profiles.battery.values.chargeLevel',
      sources: [{ cluster: 'powerSource', attribute: 'batChargeLevel' }],
      presence: 'required',
      constraints: { enum: ['ok', 'warning', 'critical'] },
    },
    {
      key: 'replacementNeeded',
      type: 'boolean',
      unit: null,
      labelKey: 'profiles.battery.values.replacementNeeded',
      sources: [{ cluster: 'powerSource', attribute: 'batReplacementNeeded' }],
      presence: 'required',
    },
  ],
  primaryValue: 'percent',
  commands: [],
  safetyClass: 'non_safety',
};

const ELECTRICAL_SENSOR: readonly VariantDefinition[] = [
  {
    key: 'electricalSensor',
    labelKey: 'profiles.electricalSensor',
    deviceTypes: [DEVICE_TYPE.electricalSensor],
  },
];

/** Electrical Power Measurement: active power, and voltage and current where the device has them. */
export const ELECTRICAL_POWER_PROFILE: ProfileDefinition = {
  key: 'electricalPower',
  group: 'energy',
  labelKey: 'profiles.electricalPower.label',
  descriptionKey: 'profiles.electricalPower.description',
  clusters: { required: ['electricalPowerMeasurement'], anyOf: [] },
  understoodFeatures: { electricalPowerMeasurement: ['directCurrent', 'alternatingCurrent'] },
  variants: ELECTRICAL_SENSOR,
  values: [
    {
      key: 'activePower',
      type: 'number',
      unit: 'W',
      labelKey: 'profiles.electricalPower.values.activePower',
      sources: [{ cluster: 'electricalPowerMeasurement', attribute: 'activePower' }],
      presence: 'required',
    },
    {
      key: 'voltage',
      type: 'number',
      unit: 'V',
      labelKey: 'profiles.electricalPower.values.voltage',
      sources: [{ cluster: 'electricalPowerMeasurement', attribute: 'voltage' }],
      presence: 'optional',
    },
    {
      key: 'current',
      type: 'number',
      unit: 'A',
      labelKey: 'profiles.electricalPower.values.current',
      sources: [{ cluster: 'electricalPowerMeasurement', attribute: 'activeCurrent' }],
      presence: 'optional',
    },
  ],
  primaryValue: 'activePower',
  commands: [],
  safetyClass: 'non_safety',
};

function energy(
  key: string,
  attribute: string,
  direction: 'importedEnergy' | 'exportedEnergy',
  kind: 'cumulative' | 'periodic',
): ValueDefinition {
  return {
    key,
    type: 'number',
    unit: 'kWh',
    labelKey: `profiles.electricalEnergy.values.${key}`,
    sources: [{ cluster: 'electricalEnergyMeasurement', attribute }],
    presence: 'expected',
    requiresFeatures: [direction, kind === 'cumulative' ? 'cumulativeEnergy' : 'periodicEnergy'],
    kind,
  };
}

/**
 * Electrical Energy Measurement. Cumulative counters and periodic values are separate values; a cumulative counter
 * that goes down or restarts is a `reset` (a wrap at the int64 limit a `wrap`), never a negative delta.
 */
export const ELECTRICAL_ENERGY_PROFILE: ProfileDefinition = {
  key: 'electricalEnergy',
  group: 'energy',
  labelKey: 'profiles.electricalEnergy.label',
  descriptionKey: 'profiles.electricalEnergy.description',
  clusters: { required: ['electricalEnergyMeasurement'], anyOf: [] },
  understoodFeatures: {
    electricalEnergyMeasurement: ['importedEnergy', 'exportedEnergy', 'cumulativeEnergy', 'periodicEnergy'],
  },
  variants: ELECTRICAL_SENSOR,
  values: [
    energy('importedCumulative', 'cumulativeEnergyImported', 'importedEnergy', 'cumulative'),
    energy('exportedCumulative', 'cumulativeEnergyExported', 'exportedEnergy', 'cumulative'),
    energy('importedPeriodic', 'periodicEnergyImported', 'importedEnergy', 'periodic'),
    energy('exportedPeriodic', 'periodicEnergyExported', 'exportedEnergy', 'periodic'),
  ],
  primaryValue: 'importedCumulative',
  commands: [],
  safetyClass: 'non_safety',
};
