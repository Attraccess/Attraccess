// Battery and standardized electrical measurement profiles. Read-only: they offer no commands.
import { DEVICE_TYPE, type AttributeName } from './clusters';
import { defineProfile, type ProfileDefinition, type ValueDefinition, type VariantDefinition } from './types';

/** Power Source BatChargeLevelEnum, by wire value. */
export const CHARGE_LEVELS = ['ok', 'warning', 'critical'] as const;
/** Power Source BatChargeStateEnum, by wire value. */
export const CHARGE_STATES = ['unknown', 'isCharging', 'isAtFullCharge', 'isNotCharging'] as const;

/**
 * Power Source BatCommonDesignationEnum, by wire value: the battery's common name. 0 (unspecified) names none. The names
 * are the same in every language.
 */
export const BATTERY_COMMON_DESIGNATIONS: readonly (string | null)[] = [
  null,
  'AAA',
  'AA',
  'C',
  'D',
  '4.5V',
  '6.0V',
  '9.0V',
  '1/2AA',
  'AAAA',
  'A',
  'B',
  'F',
  'N',
  'No. 6',
  'Sub-C',
  'A23',
  'A27',
  'BA5800',
  'Duplex',
  '4SR44',
  '523',
  '531',
  '15.0V',
  '22.5V',
  '30.0V',
  '45.0V',
  '67.5V',
  'J',
  'CR123A',
  'CR2',
  '2CR5',
  'CR-P2',
  'CR-V3',
  'SR41',
  'SR43',
  'SR44',
  'SR45',
  'SR48',
  'SR54',
  'SR55',
  'SR57',
  'SR58',
  'SR59',
  'SR60',
  'SR63',
  'SR64',
  'SR65',
  'SR66',
  'SR67',
  'SR68',
  'SR69',
  'SR516',
  'SR731',
  'SR712',
  'LR932',
  'A5',
  'A10',
  'A13',
  'A312',
  'A675',
  'AC41E',
  '10180',
  '10280',
  '10440',
  '14250',
  '14430',
  '14500',
  '14650',
  '15270',
  '16340',
  'RCR123A',
  '17500',
  '17670',
  '18350',
  '18500',
  '18650',
  '19670',
  '25500',
  '26650',
  '32600',
];

/** The battery profile's values its type is read from. */
export type BatteryTypeValue =
  'replacementDescription' | 'commonDesignation' | 'ansiDesignation' | 'iecDesignation' | 'quantity';

const text = (raw: unknown) => (typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : null);

/**
 * A battery's type and quantity as shown ("4 × AA"), from the raw readings of the battery profile's values: the type is
 * the replacement description, else the common designation, else the ANSI or IEC designation. Only the type when the
 * quantity is unknown; null (unknown) without a type.
 */
export function batteryTypeText(read: (valueKey: BatteryTypeValue) => unknown): string | null {
  const common = read('commonDesignation');
  const designation = typeof common === 'number' ? BATTERY_COMMON_DESIGNATIONS[common] : undefined;
  const candidates = [read('replacementDescription'), designation, read('ansiDesignation'), read('iecDesignation')];
  const type = candidates.map(text).find((candidate) => candidate !== null);
  if (type === undefined) return null;
  const quantity = read('quantity');
  return typeof quantity === 'number' && Number.isInteger(quantity) && quantity > 0 ? `${quantity} × ${type}` : type;
}

/** Where a battery stands in a lowest-first list without a percentage: by the device's own charge level. */
const LEVEL_PERCENT: Record<(typeof CHARGE_LEVELS)[number], number> = { critical: 0, warning: 10, ok: 100 };
const LEVEL_RANK: Record<(typeof CHARGE_LEVELS)[number], number> = { critical: 0, warning: 1, ok: 2 };

/** What a lowest-first battery order reads: the percentage and the device's charge level, null when unknown. */
export type BatteryCharge = { percent: number | null; chargeLevel: (typeof CHARGE_LEVELS)[number] | null };

/**
 * A battery's place in a lowest-first order: its percentage, else its charge level (critical as empty, warning as
 * 10 %, ok as full), null when neither is known (sorted last).
 */
export function chargeSortKey(battery: BatteryCharge): number | null {
  if (battery.percent !== null) return battery.percent;
  return battery.chargeLevel === null ? null : LEVEL_PERCENT[battery.chargeLevel];
}

/** Lowest charge first (`chargeSortKey`); on a tie the worse charge level, then a known percentage; unknown last. */
export function compareCharge(a: BatteryCharge, b: BatteryCharge): number {
  const [left, right] = [chargeSortKey(a), chargeSortKey(b)];
  if (left !== right) {
    if (left === null) return 1;
    if (right === null) return -1;
    return left - right;
  }
  const rank = (battery: BatteryCharge) => (battery.chargeLevel === null ? 3 : LEVEL_RANK[battery.chargeLevel]);
  return rank(a) - rank(b) || Number(a.percent === null) - Number(b.percent === null);
}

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
    // The battery's type and quantity in one value ("4 × AA", `batteryTypeText`).
    battery({ key: 'type', type: 'string', sources: [], presence: 'optional', derive: 'batteryType' }),
    // Read only for the battery's type; never shown on their own.
    battery({
      key: 'replacementDescription',
      type: 'string',
      sources: [{ cluster: 'powerSource', attribute: 'batReplacementDescription' }],
      presence: 'optional',
      requiresFeatures: ['replaceable'],
      role: 'constraint',
    }),
    battery({
      key: 'quantity',
      type: 'number',
      sources: [{ cluster: 'powerSource', attribute: 'batQuantity' }],
      presence: 'optional',
      requiresFeatures: ['replaceable'],
      role: 'constraint',
    }),
    battery({
      key: 'commonDesignation',
      type: 'number',
      sources: [{ cluster: 'powerSource', attribute: 'batCommonDesignation' }],
      presence: 'optional',
      requiresFeatures: ['replaceable'],
      role: 'constraint',
    }),
    battery({
      key: 'ansiDesignation',
      type: 'string',
      sources: [{ cluster: 'powerSource', attribute: 'batAnsiDesignation' }],
      presence: 'optional',
      requiresFeatures: ['replaceable'],
      role: 'constraint',
    }),
    battery({
      key: 'iecDesignation',
      type: 'string',
      sources: [{ cluster: 'powerSource', attribute: 'batIecDesignation' }],
      presence: 'optional',
      requiresFeatures: ['replaceable'],
      role: 'constraint',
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
