// Battery and standardized electrical measurement profiles. Read-only: they offer no commands.
import { DEVICE_TYPE, type AttributeName } from './clusters';
import { defineProfile, type ProfileDefinition, type ValueDefinition, type VariantDefinition } from './types';

/** Power Source BatChargeLevelEnum, by wire value. */
export const CHARGE_LEVELS = ['ok', 'warning', 'critical'] as const;
/** Power Source BatChargeStateEnum, by wire value. */
export const CHARGE_STATES = ['unknown', 'isCharging', 'isAtFullCharge', 'isNotCharging'] as const;

const battery = (definition: Omit<ValueDefinition, 'unit' | 'labelKey'> & { unit?: ValueDefinition['unit'] }) =>
  ({ unit: null, labelKey: `profiles.battery.values.${definition.key}`, ...definition }) as ValueDefinition;

/**
 * Power Source with the `battery` feature. The percentage is optional in the specification and arrives in half-percent
 * steps; the charge level and the replacement flag are mandatory with the feature and are kept as separate values: an
 * unknown percentage never falls back to the level. "Last replaced" is when Attraccess noticed a replacement or a
 * recharge (the battery notifier records it); it is unknown until then.
 */
export const BATTERY_PROFILE = defineProfile({
  key: 'battery',
  group: 'battery',
  labelKey: 'profiles.battery.label',
  descriptionKey: 'profiles.battery.description',
  clusters: { required: ['powerSource'], anyOf: [] },
  requiredFeatures: { cluster: 'powerSource', features: ['battery'] },
  understoodFeatures: { powerSource: ['battery', 'rechargeable', 'replaceable'] },
  variants: [],
  values: [
    battery({
      key: 'percent',
      type: 'number',
      unit: '%',
      sources: [{ cluster: 'powerSource', attribute: 'batPercentRemaining' }],
      presence: 'expected',
      converter: 'batteryHalfPercent',
      constraints: { min: 0, max: 100, step: 0.5 },
    }),
    battery({
      key: 'chargeLevel',
      type: 'enum',
      sources: [{ cluster: 'powerSource', attribute: 'batChargeLevel' }],
      presence: 'required',
      constraints: { enum: CHARGE_LEVELS },
      attention: ['warning', 'critical'],
    }),
    battery({
      key: 'replacementNeeded',
      type: 'boolean',
      sources: [{ cluster: 'powerSource', attribute: 'batReplacementNeeded' }],
      presence: 'required',
      attention: [true],
    }),
    battery({
      key: 'replacementDescription',
      type: 'string',
      sources: [{ cluster: 'powerSource', attribute: 'batReplacementDescription' }],
      presence: 'optional',
      requiresFeatures: ['replaceable'],
    }),
    battery({
      key: 'quantity',
      type: 'number',
      sources: [{ cluster: 'powerSource', attribute: 'batQuantity' }],
      presence: 'optional',
      requiresFeatures: ['replaceable'],
    }),
    battery({
      key: 'rechargeable',
      type: 'boolean',
      sources: [],
      presence: 'optional',
      derive: 'feature',
      feature: { cluster: 'powerSource', name: 'rechargeable' },
    }),
    battery({
      key: 'chargeState',
      type: 'enum',
      sources: [{ cluster: 'powerSource', attribute: 'batChargeState' }],
      presence: 'optional',
      requiresFeatures: ['rechargeable'],
      constraints: { enum: CHARGE_STATES },
    }),
    battery({
      key: 'chargingFault',
      type: 'boolean',
      sources: [{ cluster: 'powerSource', attribute: 'activeBatChargeFaults' }],
      presence: 'optional',
      requiresFeatures: ['rechargeable'],
      converter: 'nonEmptyList',
      attention: [true],
    }),
    battery({
      key: 'voltage',
      type: 'number',
      unit: 'V',
      sources: [{ cluster: 'powerSource', attribute: 'batVoltage' }],
      presence: 'optional',
      converter: 'millivolts',
    }),
    battery({
      key: 'lastReplaced',
      type: 'datetime',
      sources: [],
      presence: 'optional',
      derive: 'batteryLastReplaced',
    }),
  ],
  primaryValue: 'percent',
  commands: [],
  safetyClass: 'non_safety',
});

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
  attribute: AttributeName<'electricalEnergyMeasurement'>,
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
