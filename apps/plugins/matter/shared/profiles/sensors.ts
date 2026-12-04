// Sensor profiles: contact, occupancy, temperature and relative humidity. Read-only: they offer no commands.
import { DEVICE_TYPE } from './clusters';
import type { ProfileDefinition, ValueDefinition } from './types';

const labels = (key: string) => ({ labelKey: `profiles.${key}.label`, descriptionKey: `profiles.${key}.description` });

/**
 * Boolean State on a Contact Sensor: `true` means the contact is closed (Matter Device Library, Contact Sensor). Other
 * device types give the same cluster another meaning (freezing, a leak, rain), so they never match this profile.
 */
export const CONTACT_PROFILE: ProfileDefinition = {
  key: 'contact',
  group: 'sensor',
  ...labels('contact'),
  clusters: { required: ['booleanState'], anyOf: [] },
  understoodFeatures: {},
  variants: [
    {
      key: 'contactSensor',
      labelKey: 'profiles.contact.variants.contactSensor',
      deviceTypes: [DEVICE_TYPE.contactSensor],
    },
  ],
  excludedDeviceTypes: [DEVICE_TYPE.waterFreezeDetector, DEVICE_TYPE.waterLeakDetector, DEVICE_TYPE.rainSensor],
  values: [
    {
      key: 'closed',
      type: 'boolean',
      unit: null,
      labelKey: 'profiles.contact.values.closed',
      sources: [{ cluster: 'booleanState', attribute: 'stateValue' }],
      presence: 'required',
    },
  ],
  primaryValue: 'closed',
  commands: [],
  safetyClass: 'non_safety',
};

export const OCCUPANCY_PROFILE: ProfileDefinition = {
  key: 'occupancy',
  group: 'sensor',
  ...labels('occupancy'),
  clusters: { required: ['occupancySensing'], anyOf: [] },
  understoodFeatures: {},
  variants: [
    {
      key: 'occupancySensor',
      labelKey: 'profiles.occupancy.variants.occupancySensor',
      deviceTypes: [DEVICE_TYPE.occupancySensor],
    },
  ],
  values: [
    {
      key: 'occupied',
      type: 'boolean',
      unit: null,
      labelKey: 'profiles.occupancy.values.occupied',
      sources: [{ cluster: 'occupancySensing', attribute: 'occupancy' }],
      presence: 'required',
    },
  ],
  primaryValue: 'occupied',
  commands: [],
  safetyClass: 'non_safety',
};

type MeasurementCluster = 'temperatureMeasurement' | 'relativeHumidityMeasurement';

/** A measurement's MeasuredValue (hundredths in Matter), with the catalogue's static bounds. */
function measurement(
  key: 'temperature' | 'humidity',
  cluster: MeasurementCluster,
  unit: 'Cel' | '%',
  bounds: { min: number; max: number },
): ValueDefinition {
  return {
    key,
    type: 'number',
    unit,
    labelKey: `profiles.${key}.values.${key}`,
    sources: [{ cluster, attribute: 'measuredValue' }],
    presence: 'required',
    constraints: { ...bounds, step: 0.01 },
  };
}

/** The device's own bounds: mandatory in the specification, read only to narrow the value's constraints. */
const boundsOf = (cluster: MeasurementCluster, unit: 'Cel' | '%') =>
  (['minMeasuredValue', 'maxMeasuredValue'] as const).map((attribute): ValueDefinition => ({
    key: attribute,
    type: 'number',
    unit,
    labelKey: `profiles.measurement.${attribute}`,
    sources: [{ cluster, attribute }],
    presence: 'expected',
    role: 'constraint',
  }));

export const TEMPERATURE_PROFILE: ProfileDefinition = {
  key: 'temperature',
  group: 'sensor',
  ...labels('temperature'),
  clusters: { required: ['temperatureMeasurement'], anyOf: [] },
  understoodFeatures: {},
  variants: [
    {
      key: 'temperatureSensor',
      labelKey: 'profiles.temperature.variants.temperatureSensor',
      deviceTypes: [DEVICE_TYPE.temperatureSensor],
    },
  ],
  // The cluster's int16 range: -273.15 °C to 327.67 °C.
  values: [
    measurement('temperature', 'temperatureMeasurement', 'Cel', { min: -273.15, max: 327.67 }),
    ...boundsOf('temperatureMeasurement', 'Cel'),
  ],
  primaryValue: 'temperature',
  commands: [],
  safetyClass: 'non_safety',
};

export const HUMIDITY_PROFILE: ProfileDefinition = {
  key: 'humidity',
  group: 'sensor',
  ...labels('humidity'),
  clusters: { required: ['relativeHumidityMeasurement'], anyOf: [] },
  understoodFeatures: {},
  variants: [
    {
      key: 'humiditySensor',
      labelKey: 'profiles.humidity.variants.humiditySensor',
      deviceTypes: [DEVICE_TYPE.humiditySensor],
    },
  ],
  values: [
    measurement('humidity', 'relativeHumidityMeasurement', '%', { min: 0, max: 100 }),
    ...boundsOf('relativeHumidityMeasurement', '%'),
  ],
  primaryValue: 'humidity',
  commands: [],
  safetyClass: 'non_safety',
};
