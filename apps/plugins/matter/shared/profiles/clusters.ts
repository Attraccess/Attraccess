// Matter cluster, attribute, command and device type IDs the standard profiles use (Matter 1.3 Application Cluster
// and Device Library specifications). Plain data: the backend and the plugin frontend both import it.

export const CLUSTER = {
  powerSource: 0x002f,
  onOff: 0x0006,
  levelControl: 0x0008,
  basicInformation: 0x0028,
  bridgedDeviceBasicInformation: 0x0039,
  booleanState: 0x0045,
  airQuality: 0x005b,
  smokeCoAlarm: 0x005c,
  valveConfigurationAndControl: 0x0081,
  electricalPowerMeasurement: 0x0090,
  electricalEnergyMeasurement: 0x0091,
  doorLock: 0x0101,
  windowCovering: 0x0102,
  fanControl: 0x0202,
  colorControl: 0x0300,
  illuminanceMeasurement: 0x0400,
  temperatureMeasurement: 0x0402,
  pressureMeasurement: 0x0403,
  flowMeasurement: 0x0404,
  relativeHumidityMeasurement: 0x0405,
  occupancySensing: 0x0406,
  carbonDioxideConcentrationMeasurement: 0x040d,
  pm25ConcentrationMeasurement: 0x042a,
  pm1ConcentrationMeasurement: 0x042c,
  pm10ConcentrationMeasurement: 0x042d,
  totalVolatileOrganicCompoundsConcentrationMeasurement: 0x042e,
} as const;

export type ClusterName = keyof typeof CLUSTER;

/** The attributes every Concentration Measurement cluster shares. */
const CONCENTRATION = { measuredValue: 0x0000, measurementUnit: 0x0008, levelValue: 0x000a } as const;
/** The attributes the plain measurement clusters share. */
const MEASUREMENT = { measuredValue: 0x0000, minMeasuredValue: 0x0001, maxMeasuredValue: 0x0002 } as const;

/** Attribute IDs by cluster, named like the specification (camelCase). They name the plugin's state keys. */
export const ATTRIBUTE = {
  onOff: { onOff: 0x0000 },
  levelControl: { currentLevel: 0x0000, minLevel: 0x0002, maxLevel: 0x0003 },
  booleanState: { stateValue: 0x0000 },
  occupancySensing: { occupancy: 0x0000, occupancySensorType: 0x0001 },
  temperatureMeasurement: { ...MEASUREMENT, tolerance: 0x0003 },
  relativeHumidityMeasurement: { ...MEASUREMENT, tolerance: 0x0003 },
  illuminanceMeasurement: MEASUREMENT,
  pressureMeasurement: MEASUREMENT,
  flowMeasurement: MEASUREMENT,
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
    batReplacementDescription: 0x0013,
    batCommonDesignation: 0x0014,
    batAnsiDesignation: 0x0015,
    batIecDesignation: 0x0016,
    batQuantity: 0x0019,
    batChargeState: 0x001a,
    activeBatChargeFaults: 0x001e,
  },
  electricalPowerMeasurement: { voltage: 0x0004, activeCurrent: 0x0005, activePower: 0x0008 },
  electricalEnergyMeasurement: {
    cumulativeEnergyImported: 0x0001,
    cumulativeEnergyExported: 0x0002,
    periodicEnergyImported: 0x0003,
    periodicEnergyExported: 0x0004,
  },
  doorLock: { lockState: 0x0000, doorState: 0x0003, requirePinForRemoteOperation: 0x0033 },
  windowCovering: {
    operationalStatus: 0x000a,
    targetPositionLiftPercent100ths: 0x000b,
    targetPositionTiltPercent100ths: 0x000c,
    currentPositionLiftPercent100ths: 0x000e,
    currentPositionTiltPercent100ths: 0x000f,
  },
  colorControl: {
    currentHue: 0x0000,
    currentSaturation: 0x0001,
    currentX: 0x0003,
    currentY: 0x0004,
    colorTemperatureMireds: 0x0007,
    colorMode: 0x0008,
    colorTempPhysicalMinMireds: 0x400b,
    colorTempPhysicalMaxMireds: 0x400c,
  },
  valveConfigurationAndControl: {
    openDuration: 0x0000,
    remainingDuration: 0x0003,
    currentState: 0x0004,
    targetState: 0x0005,
    currentLevel: 0x0006,
    targetLevel: 0x0007,
    valveFault: 0x0009,
    levelStep: 0x000a,
  },
  fanControl: { fanMode: 0x0000, fanModeSequence: 0x0001, percentSetting: 0x0002, percentCurrent: 0x0003 },
  smokeCoAlarm: {
    expressedState: 0x0000,
    smokeState: 0x0001,
    coState: 0x0002,
    batteryAlert: 0x0003,
    testInProgress: 0x0005,
    hardwareFaultAlert: 0x0006,
    endOfServiceAlert: 0x0007,
  },
  airQuality: { airQuality: 0x0000 },
  carbonDioxideConcentrationMeasurement: CONCENTRATION,
  pm25ConcentrationMeasurement: CONCENTRATION,
  pm1ConcentrationMeasurement: CONCENTRATION,
  pm10ConcentrationMeasurement: CONCENTRATION,
  totalVolatileOrganicCompoundsConcentrationMeasurement: CONCENTRATION,
  basicInformation: { reachable: 0x0011 },
  bridgedDeviceBasicInformation: { reachable: 0x0011 },
} as const satisfies Record<ClusterName, Record<string, number>>;

/** The attribute names of one cluster: a wrong cluster/attribute pairing does not compile. */
export type AttributeName<C extends ClusterName> = keyof (typeof ATTRIBUTE)[C] & string;

/** The concentration measurement features (Matter 1.3, 2.10.4). */
const CONCENTRATION_FEATURES = [
  'numericMeasurement',
  'levelIndication',
  'mediumLevel',
  'criticalLevel',
  'peakMeasurement',
  'averageMeasurement',
] as const;

/**
 * Feature bit names by cluster, in bit order (bit 0 first). Only the clusters whose features a profile reads. A bit
 * the plugin never reads keeps a placeholder name (`bit<n>`) so the later bits stay in place.
 */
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
    'faceCredentials',
    'credentialOverTheAirAccess',
    'user',
    'notification',
    'yearDayAccessSchedules',
    'holidaySchedules',
    'unbolting',
  ],
  windowCovering: ['lift', 'tilt', 'positionAwareLift', 'absolutePosition', 'positionAwareTilt'],
  colorControl: ['hueSaturation', 'enhancedHue', 'colorLoop', 'xy', 'colorTemperature'],
  valveConfigurationAndControl: ['timeSync', 'level'],
  fanControl: ['multiSpeed', 'auto', 'rocking', 'wind', 'step', 'airflowDirection'],
  smokeCoAlarm: ['smokeAlarm', 'coAlarm'],
  airQuality: ['fair', 'moderate', 'veryPoor', 'extremelyPoor'],
  carbonDioxideConcentrationMeasurement: CONCENTRATION_FEATURES,
  pm25ConcentrationMeasurement: CONCENTRATION_FEATURES,
  pm1ConcentrationMeasurement: CONCENTRATION_FEATURES,
  pm10ConcentrationMeasurement: CONCENTRATION_FEATURES,
  totalVolatileOrganicCompoundsConcentrationMeasurement: CONCENTRATION_FEATURES,
  powerSource: ['wired', 'battery', 'rechargeable', 'replaceable'],
  electricalPowerMeasurement: ['directCurrent', 'alternatingCurrent', 'polyphasePower', 'harmonics', 'powerQuality'],
  electricalEnergyMeasurement: ['importedEnergy', 'exportedEnergy', 'cumulativeEnergy', 'periodicEnergy'],
} as const satisfies Partial<Record<ClusterName, readonly string[]>>;

/** The feature names of one cluster (none for a cluster whose features no profile reads). */
export type FeatureName<C extends ClusterName> = C extends keyof typeof FEATURE_BITS
  ? (typeof FEATURE_BITS)[C][number]
  : never;

/** The names of the feature bits set in `featureMap`. An unknown cluster or a null map gives none. */
export function featureNames(cluster: ClusterName, featureMap: number | null): string[] {
  const names = (FEATURE_BITS as Partial<Record<ClusterName, readonly string[]>>)[cluster];
  if (!names || featureMap === null) return [];
  return names.filter((_name, bit) => (featureMap & (1 << bit)) !== 0);
}

/** Device type IDs the profiles use to refine a variant label or to rule out another meaning of a shared cluster. */
export const DEVICE_TYPE = {
  aggregator: 0x000e,
  doorLock: 0x000a,
  contactSensor: 0x0015,
  waterFreezeDetector: 0x0041,
  waterValve: 0x0042,
  waterLeakDetector: 0x0043,
  rainSensor: 0x0044,
  airQualitySensor: 0x002c,
  smokeCoAlarm: 0x0076,
  fan: 0x002b,
  occupancySensor: 0x0107,
  lightSensor: 0x0106,
  temperatureSensor: 0x0302,
  pressureSensor: 0x0305,
  flowSensor: 0x0306,
  humiditySensor: 0x0307,
  onOffLight: 0x0100,
  dimmableLight: 0x0101,
  colorTemperatureLight: 0x010c,
  extendedColorLight: 0x010d,
  onOffPlugInUnit: 0x010a,
  dimmablePlugInUnit: 0x010b,
  mountedOnOffControl: 0x010f,
  mountedDimmableLoadControl: 0x0110,
  windowCovering: 0x0202,
  electricalSensor: 0x0510,
} as const;

/** Command IDs per cluster. */
export const COMMAND = {
  onOff: { off: 0x00, on: 0x01, toggle: 0x02 },
  levelControl: { moveToLevelWithOnOff: 0x04 },
  doorLock: { lockDoor: 0x00, unlockDoor: 0x01, unboltDoor: 0x27 },
  windowCovering: {
    upOrOpen: 0x00,
    downOrClose: 0x01,
    stopMotion: 0x02,
    goToLiftPercentage: 0x05,
    goToTiltPercentage: 0x08,
  },
  colorControl: { moveToHueAndSaturation: 0x06, moveToColor: 0x07, moveToColorTemperature: 0x0a },
  valveConfigurationAndControl: { open: 0x00, close: 0x01 },
} as const;
