// Read-only environment sensors: air quality, concentrations (CO₂, PM1, PM2.5, PM10, TVOC), light, pressure and flow.
// A concentration shows its measured value with the unit the device names, or its level, as its features say.
import type { ClusterName } from './clusters';
import { DEVICE_TYPE } from './clusters';
import { defineProfile, type ProfileDefinition, type ProfileKey, type Unit, type ValueDefinition } from './types';

/** Air Quality AirQualityEnum, by wire value. */
export const AIR_QUALITY_LEVELS = ['unknown', 'good', 'fair', 'moderate', 'poor', 'veryPoor', 'extremelyPoor'] as const;
/** Concentration Measurement LevelValueEnum, by wire value. */
export const CONCENTRATION_LEVELS = ['unknown', 'low', 'medium', 'high', 'critical'] as const;

export const AIR_QUALITY_PROFILE = defineProfile({
  key: 'airQuality',
  group: 'sensor',
  labelKey: 'profiles.airQuality.label',
  descriptionKey: 'profiles.airQuality.description',
  clusters: { required: ['airQuality'], anyOf: [] },
  understoodFeatures: {},
  variants: [
    {
      key: 'airQualitySensor',
      labelKey: 'profiles.airQuality.variants.airQualitySensor',
      deviceTypes: [DEVICE_TYPE.airQualitySensor],
    },
  ],
  values: [
    {
      key: 'airQuality',
      type: 'enum',
      unit: null,
      labelKey: 'profiles.airQuality.values.airQuality',
      sources: [{ cluster: 'airQuality', attribute: 'airQuality' }],
      presence: 'required',
      constraints: { enum: AIR_QUALITY_LEVELS },
      attention: ['poor', 'veryPoor', 'extremelyPoor'],
    },
  ],
  primaryValue: 'airQuality',
  commands: [],
  safetyClass: 'non_safety',
});

type ConcentrationCluster = Extract<
  ClusterName,
  | 'carbonDioxideConcentrationMeasurement'
  | 'pm1ConcentrationMeasurement'
  | 'pm25ConcentrationMeasurement'
  | 'pm10ConcentrationMeasurement'
  | 'totalVolatileOrganicCompoundsConcentrationMeasurement'
>;

/** One concentration cluster: the measured value (NumericMeasurement) and the level (LevelIndication). */
function concentration(key: ProfileKey, cluster: ConcentrationCluster): ProfileDefinition {
  const values: ValueDefinition[] = [
    {
      key: 'measuredValue',
      type: 'number',
      unit: null,
      unitFrom: 'measurementUnit',
      labelKey: `profiles.${key}.values.measuredValue`,
      sources: [{ cluster, attribute: 'measuredValue' }],
      presence: 'expected',
      requiresFeatures: ['numericMeasurement'],
    },
    {
      key: 'level',
      type: 'enum',
      unit: null,
      labelKey: `profiles.${key}.values.level`,
      sources: [{ cluster, attribute: 'levelValue' }],
      presence: 'expected',
      requiresFeatures: ['levelIndication'],
      constraints: { enum: CONCENTRATION_LEVELS },
      attention: ['high', 'critical'],
    },
    {
      key: 'measurementUnit',
      type: 'number',
      unit: null,
      labelKey: `profiles.${key}.values.measuredValue`,
      sources: [{ cluster, attribute: 'measurementUnit' }],
      presence: 'optional',
      requiresFeatures: ['numericMeasurement'],
      role: 'constraint',
      converter: 'concentrationUnit',
    },
  ];
  return defineProfile({
    key,
    group: 'sensor',
    labelKey: `profiles.${key}.label`,
    descriptionKey: `profiles.${key}.description`,
    clusters: { required: [cluster], anyOf: [] },
    understoodFeatures: { [cluster]: ['numericMeasurement', 'levelIndication'] },
    variants: [],
    values,
    primaryValue: 'measuredValue',
    commands: [],
    safetyClass: 'non_safety',
  });
}

export const CO2_PROFILE = concentration('co2', 'carbonDioxideConcentrationMeasurement');
export const PM1_PROFILE = concentration('pm1', 'pm1ConcentrationMeasurement');
export const PM25_PROFILE = concentration('pm25', 'pm25ConcentrationMeasurement');
export const PM10_PROFILE = concentration('pm10', 'pm10ConcentrationMeasurement');
export const TVOC_PROFILE = concentration('tvoc', 'totalVolatileOrganicCompoundsConcentrationMeasurement');

type PlainMeasurement = Extract<ClusterName, 'illuminanceMeasurement' | 'pressureMeasurement' | 'flowMeasurement'>;

/** A plain measurement cluster's MeasuredValue through its converter. */
function measured(
  key: 'illuminance' | 'pressure' | 'flow',
  cluster: PlainMeasurement,
  unit: Unit,
  converterName: 'illuminanceLux' | 'pressureKpa' | 'flowCubicMetresPerHour',
  deviceType: number,
): ProfileDefinition {
  return defineProfile({
    key,
    group: 'sensor',
    labelKey: `profiles.${key}.label`,
    descriptionKey: `profiles.${key}.description`,
    clusters: { required: [cluster], anyOf: [] },
    understoodFeatures: {},
    variants: [{ key: `${key}Sensor`, labelKey: `profiles.${key}.variants.sensor`, deviceTypes: [deviceType] }],
    values: [
      {
        key,
        type: 'number',
        unit,
        labelKey: `profiles.${key}.values.${key}`,
        sources: [{ cluster, attribute: 'measuredValue' }],
        presence: 'required',
        converter: converterName,
      },
    ],
    primaryValue: key,
    commands: [],
    safetyClass: 'non_safety',
  });
}

export const ILLUMINANCE_PROFILE = measured(
  'illuminance',
  'illuminanceMeasurement',
  'lx',
  'illuminanceLux',
  DEVICE_TYPE.lightSensor,
);
export const PRESSURE_PROFILE = measured(
  'pressure',
  'pressureMeasurement',
  'kPa',
  'pressureKpa',
  DEVICE_TYPE.pressureSensor,
);
export const FLOW_PROFILE = measured(
  'flow',
  'flowMeasurement',
  'm3/h',
  'flowCubicMetresPerHour',
  DEVICE_TYPE.flowSensor,
);
