// Matter cluster, attribute, command and device type IDs the standard profiles use (Matter 1.3 Application Cluster
// and Device Library specifications). Plain data: the backend and the plugin frontend both import it.

export const CLUSTER = {
  powerSource: 0x002f,
  onOff: 0x0006,
  levelControl: 0x0008,
  basicInformation: 0x0028,
  bridgedDeviceBasicInformation: 0x0039,
  booleanState: 0x0045,
  electricalPowerMeasurement: 0x0090,
  electricalEnergyMeasurement: 0x0091,
  doorLock: 0x0101,
  temperatureMeasurement: 0x0402,
  relativeHumidityMeasurement: 0x0405,
  occupancySensing: 0x0406,
} as const;

export type ClusterName = keyof typeof CLUSTER;

/** Attribute IDs by cluster, named like the specification (camelCase). They name the plugin's state keys. */
export const ATTRIBUTE = {
  onOff: { onOff: 0x0000 },
  levelControl: { currentLevel: 0x0000, minLevel: 0x0002, maxLevel: 0x0003 },
  booleanState: { stateValue: 0x0000 },
  occupancySensing: { occupancy: 0x0000, occupancySensorType: 0x0001 },
  temperatureMeasurement: {
    measuredValue: 0x0000,
    minMeasuredValue: 0x0001,
    maxMeasuredValue: 0x0002,
    tolerance: 0x0003,
  },
  relativeHumidityMeasurement: {
    measuredValue: 0x0000,
    minMeasuredValue: 0x0001,
    maxMeasuredValue: 0x0002,
    tolerance: 0x0003,
  },
  powerSource: {
    status: 0x0000,
    order: 0x0001,
    description: 0x0002,
    batVoltage: 0x000b,
    batPercentRemaining: 0x000c,
    batTimeRemaining: 0x000d,
    batChargeLevel: 0x000e,
    batReplacementNeeded: 0x000f,
    batPresent: 0x0011,
    batChargeState: 0x001a,
  },
  electricalPowerMeasurement: { voltage: 0x0004, activeCurrent: 0x0005, activePower: 0x0008 },
  electricalEnergyMeasurement: {
    cumulativeEnergyImported: 0x0001,
    cumulativeEnergyExported: 0x0002,
    periodicEnergyImported: 0x0003,
    periodicEnergyExported: 0x0004,
  },
  doorLock: { lockState: 0x0000, doorState: 0x0003 },
  basicInformation: { reachable: 0x0011 },
  bridgedDeviceBasicInformation: { reachable: 0x0011 },
} as const satisfies Record<ClusterName, Record<string, number>>;

/** Feature bit names by cluster, in bit order (bit 0 first). Only the clusters whose features a profile reads. */
export const FEATURE_BITS = {
  onOff: ['lighting', 'deadFrontBehavior', 'offOnly'],
  levelControl: ['onOff', 'lighting', 'frequency'],
  doorLock: [
    'pinCredential',
    'rfidCredential',
    'fingerCredentials',
    'logging',
    'weekDayAccessSchedules',
    'doorPositionSensor',
  ],
  powerSource: ['wired', 'battery', 'rechargeable', 'replaceable'],
  electricalPowerMeasurement: ['directCurrent', 'alternatingCurrent', 'polyphasePower', 'harmonics', 'powerQuality'],
  electricalEnergyMeasurement: ['importedEnergy', 'exportedEnergy', 'cumulativeEnergy', 'periodicEnergy'],
} as const satisfies Partial<Record<ClusterName, readonly string[]>>;

/** The names of the feature bits set in `featureMap`. An unknown cluster or a null map gives none. */
export function featureNames(cluster: ClusterName, featureMap: number | null): string[] {
  const names = (FEATURE_BITS as Partial<Record<ClusterName, readonly string[]>>)[cluster];
  if (!names || featureMap === null) return [];
  return names.filter((_name, bit) => (featureMap & (1 << bit)) !== 0);
}

/** Device type IDs the profiles use to refine a variant label or to rule out another meaning of a shared cluster. */
export const DEVICE_TYPE = {
  aggregator: 0x000e,
  contactSensor: 0x0015,
  waterFreezeDetector: 0x0041,
  waterLeakDetector: 0x0043,
  rainSensor: 0x0044,
  occupancySensor: 0x0107,
  temperatureSensor: 0x0302,
  humiditySensor: 0x0307,
  onOffLight: 0x0100,
  dimmableLight: 0x0101,
  onOffPlugInUnit: 0x010a,
  dimmablePlugInUnit: 0x010b,
  mountedOnOffControl: 0x010f,
  mountedDimmableLoadControl: 0x0110,
  electricalSensor: 0x0510,
} as const;

/** Command IDs per cluster. */
export const COMMAND = {
  onOff: { off: 0x00, on: 0x01, toggle: 0x02 },
  levelControl: { moveToLevelWithOnOff: 0x04 },
} as const;
