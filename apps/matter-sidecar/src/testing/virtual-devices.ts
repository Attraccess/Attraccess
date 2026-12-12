// Test-only: virtual matter.js devices of the kinds the plugin's profiles cover (ATT-1548), one commissionable node
// each. Every helper takes initial values per behavior (`initial`) and returns a `VirtualNode` whose `set` changes
// attribute values as the device would. Excluded from the shipped build (tsconfig.app.json).
import { Endpoint } from '@matter/main';
import {
  AirQualityServer,
  BooleanStateServer,
  CarbonDioxideConcentrationMeasurementServer,
  ColorControlServer,
  ElectricalEnergyMeasurementServer,
  ElectricalPowerMeasurementServer,
  FanControlServer,
  Pm25ConcentrationMeasurementServer,
  SmokeCoAlarmServer,
  ValveConfigurationAndControlServer,
  WindowCoveringServer,
} from '@matter/main/behaviors';
import {
  AirQuality,
  ColorControl,
  ConcentrationMeasurement,
  ElectricalPowerMeasurement,
  FanControl,
  SmokeCoAlarm,
  ValveConfigurationAndControl,
  WindowCovering,
} from '@matter/main/clusters';
import {
  AirQualitySensorDevice,
  ExtendedColorLightDevice,
  FanDevice,
  FlowSensorDevice,
  LightSensorDevice,
  OnOffPlugInUnitDevice,
  PressureSensorDevice,
  SmokeCoAlarmDevice,
  WaterLeakDetectorDevice,
  WaterValveDevice,
  WindowCoveringDevice,
} from '@matter/main/devices';
import { batteryPowerSource, type BatteryKind } from './virtual-lock-devices';
import { startVirtualNode, type ClusterValues, type Credentials, type VirtualNode } from './virtual-node';

export type VirtualDeviceOptions = {
  fixed?: Credentials;
  /** Initial values, keyed by behavior ID; they override the helper's defaults. */
  initial?: ClusterValues;
};

type Kind = { name: string; serial: string; productId: number; deviceType: number };

/** Merges the defaults of each behavior with the test's initial values. */
function valuesOf(defaults: ClusterValues, initial: ClusterValues = {}): ClusterValues {
  const merged: ClusterValues = { ...initial };
  for (const [behavior, values] of Object.entries(defaults)) merged[behavior] = { ...values, ...initial[behavior] };
  return merged;
}

async function start(
  storageDir: string,
  port: number,
  kind: Kind,
  /** The endpoint's device type, with the server behaviors and features of the kind. */
  type: unknown,
  defaults: ClusterValues,
  options: VirtualDeviceOptions,
): Promise<VirtualNode> {
  const endpoint = new Endpoint(type as never, { id: 'device', ...valuesOf(defaults, options.initial) } as never);
  return startVirtualNode({ storageDir, port, fixed: options.fixed, ...kind }, endpoint);
}

export type WindowCoveringOptions = VirtualDeviceOptions & {
  /** Adds Tilt and PositionAwareTilt to Lift and PositionAwareLift. */
  tilt?: boolean;
};

/** A window covering with lift and position aware lift, optionally tilt and position aware tilt. */
export function startVirtualWindowCovering(storageDir: string, port: number, options: WindowCoveringOptions = {}) {
  const behavior = options.tilt
    ? WindowCoveringServer.with('Lift', 'PositionAwareLift', 'Tilt', 'PositionAwareTilt')
    : WindowCoveringServer.with('Lift', 'PositionAwareLift');
  const tilt = options.tilt
    ? { currentPositionTiltPercent100ths: 0, targetPositionTiltPercent100ths: 0, currentPositionTiltPercentage: 0 }
    : {};
  return start(
    storageDir,
    port,
    {
      name: 'Virtual covering',
      serial: 'virtual-covering',
      productId: 0x8020,
      deviceType: WindowCoveringDevice.deviceType,
    },
    WindowCoveringDevice.with(behavior),
    {
      windowCovering: {
        type: options.tilt
          ? WindowCovering.WindowCoveringType.TiltBlindLift
          : WindowCovering.WindowCoveringType.Rollershade,
        endProductType: options.tilt
          ? WindowCovering.EndProductType.InteriorBlind
          : WindowCovering.EndProductType.RollerShade,
        currentPositionLiftPercent100ths: 0,
        targetPositionLiftPercent100ths: 0,
        currentPositionLiftPercentage: 0,
        ...tilt,
      },
    },
    options,
  );
}

/** An extended colour light: On/Off, Level Control, and Color Control with HS, XY and colour temperature. */
export function startVirtualColorLight(storageDir: string, port: number, options: VirtualDeviceOptions = {}) {
  return start(
    storageDir,
    port,
    {
      name: 'Virtual colour light',
      serial: 'virtual-color-light',
      productId: 0x8021,
      deviceType: ExtendedColorLightDevice.deviceType,
    },
    ExtendedColorLightDevice.with(ColorControlServer.with('HueSaturation', 'Xy', 'ColorTemperature')),
    {
      colorControl: {
        colorTempPhysicalMinMireds: 153,
        colorTempPhysicalMaxMireds: 500,
        coupleColorTempToLevelMinMireds: 153,
        startUpColorTemperatureMireds: null,
        colorTemperatureMireds: 250,
        colorMode: ColorControl.ColorMode.ColorTemperatureMireds,
        enhancedColorMode: ColorControl.EnhancedColorMode.ColorTemperatureMireds,
        currentHue: 0,
        currentSaturation: 0,
        currentX: 0x616b,
        currentY: 0x607d,
      },
    },
    options,
  );
}

/** A water valve with Valve Configuration and Control and its level feature (LevelStep 10). */
export function startVirtualValve(storageDir: string, port: number, options: VirtualDeviceOptions = {}) {
  return start(
    storageDir,
    port,
    { name: 'Virtual valve', serial: 'virtual-valve', productId: 0x8022, deviceType: WaterValveDevice.deviceType },
    WaterValveDevice.with(ValveConfigurationAndControlServer.with('Level')),
    {
      valveConfigurationAndControl: {
        currentState: ValveConfigurationAndControl.ValveState.Closed,
        targetState: null,
        currentLevel: 0,
        targetLevel: null,
        levelStep: 10,
        openDuration: null,
        defaultOpenDuration: null,
        remainingDuration: null,
      },
    },
    options,
  );
}

/**
 * A fan with Fan Control, MultiSpeed and Auto: FanModeSequence Off/Low/Med/High/Auto, SpeedMax 10. FanMode,
 * PercentSetting and SpeedSetting are writable.
 */
export function startVirtualFan(storageDir: string, port: number, options: VirtualDeviceOptions = {}) {
  return start(
    storageDir,
    port,
    { name: 'Virtual fan', serial: 'virtual-fan', productId: 0x8023, deviceType: FanDevice.deviceType },
    FanDevice.with(FanControlServer.with('MultiSpeed', 'Auto')),
    {
      fanControl: {
        fanMode: FanControl.FanMode.Off,
        fanModeSequence: FanControl.FanModeSequence.OffLowMedHighAuto,
        percentSetting: 0,
        percentCurrent: 0,
        speedMax: 10,
        speedSetting: 0,
        speedCurrent: 0,
      },
    },
    options,
  );
}

export type SmokeCoAlarmOptions = VirtualDeviceOptions & { battery?: BatteryKind };

/** A smoke and CO alarm, optionally battery powered. */
export function startVirtualSmokeCoAlarm(storageDir: string, port: number, options: SmokeCoAlarmOptions = {}) {
  const alarm = SmokeCoAlarmServer.with('SmokeAlarm', 'CoAlarm');
  const power = options.battery ? batteryPowerSource(options.battery) : null;
  return start(
    storageDir,
    port,
    { name: 'Virtual alarm', serial: 'virtual-alarm', productId: 0x8024, deviceType: SmokeCoAlarmDevice.deviceType },
    power ? SmokeCoAlarmDevice.with(alarm, power.behavior) : SmokeCoAlarmDevice.with(alarm),
    {
      smokeCoAlarm: {
        expressedState: SmokeCoAlarm.ExpressedState.Normal,
        smokeState: SmokeCoAlarm.AlarmState.Normal,
        coState: SmokeCoAlarm.AlarmState.Normal,
        batteryAlert: SmokeCoAlarm.AlarmState.Normal,
        testInProgress: false,
        hardwareFaultAlert: false,
        endOfServiceAlert: SmokeCoAlarm.EndOfService.Normal,
      },
      ...(power ? { powerSource: power.state } : {}),
    },
    options,
  );
}

/** A water leak detector (device type 0x0043): Boolean State, `stateValue` true while it detects water. */
export function startVirtualLeakDetector(storageDir: string, port: number, options: VirtualDeviceOptions = {}) {
  return start(
    storageDir,
    port,
    {
      name: 'Virtual leak detector',
      serial: 'virtual-leak',
      productId: 0x8025,
      deviceType: WaterLeakDetectorDevice.deviceType,
    },
    WaterLeakDetectorDevice.with(BooleanStateServer),
    { booleanState: { stateValue: false } },
    options,
  );
}

const numericConcentration = (
  measuredValue: number,
  maxMeasuredValue: number,
  unit: ConcentrationMeasurement.MeasurementUnit,
) => ({
  measuredValue,
  minMeasuredValue: 0,
  maxMeasuredValue,
  measurementUnit: unit,
  measurementMedium: ConcentrationMeasurement.MeasurementMedium.Air,
});

/** An air quality sensor: Air Quality (fair, moderate, very poor) plus numeric CO2 (ppm) and PM2.5 (µg/m³). */
export function startVirtualAirQualitySensor(storageDir: string, port: number, options: VirtualDeviceOptions = {}) {
  return start(
    storageDir,
    port,
    {
      name: 'Virtual air sensor',
      serial: 'virtual-air',
      productId: 0x8026,
      deviceType: AirQualitySensorDevice.deviceType,
    },
    AirQualitySensorDevice.with(
      AirQualityServer.with('Fair', 'Moderate', 'VeryPoor'),
      CarbonDioxideConcentrationMeasurementServer.with('NumericMeasurement'),
      Pm25ConcentrationMeasurementServer.with('NumericMeasurement'),
    ),
    {
      airQuality: { airQuality: AirQuality.AirQualityEnum.Good },
      carbonDioxideConcentrationMeasurement: numericConcentration(
        600,
        5_000,
        ConcentrationMeasurement.MeasurementUnit.Ppm,
      ),
      pm25ConcentrationMeasurement: numericConcentration(8, 1_000, ConcentrationMeasurement.MeasurementUnit.Ugm3),
    },
    options,
  );
}

/** A light sensor: Illuminance Measurement, MeasuredValue as 10000·log10(lux)+1. */
export function startVirtualLightSensor(storageDir: string, port: number, options: VirtualDeviceOptions = {}) {
  return start(
    storageDir,
    port,
    {
      name: 'Virtual light sensor',
      serial: 'virtual-light-sensor',
      productId: 0x8027,
      deviceType: LightSensorDevice.deviceType,
    },
    LightSensorDevice,
    { illuminanceMeasurement: { measuredValue: 20_001, minMeasuredValue: 1, maxMeasuredValue: 0xfffe } },
    options,
  );
}

/** A pressure sensor: Pressure Measurement in kPa·10. */
export function startVirtualPressureSensor(storageDir: string, port: number, options: VirtualDeviceOptions = {}) {
  return start(
    storageDir,
    port,
    {
      name: 'Virtual pressure sensor',
      serial: 'virtual-pressure',
      productId: 0x8028,
      deviceType: PressureSensorDevice.deviceType,
    },
    PressureSensorDevice,
    { pressureMeasurement: { measuredValue: 1_013, minMeasuredValue: 300, maxMeasuredValue: 1_100 } },
    options,
  );
}

/** A flow sensor: Flow Measurement in m³/h·10. */
export function startVirtualFlowSensor(storageDir: string, port: number, options: VirtualDeviceOptions = {}) {
  return start(
    storageDir,
    port,
    { name: 'Virtual flow sensor', serial: 'virtual-flow', productId: 0x8029, deviceType: FlowSensorDevice.deviceType },
    FlowSensorDevice,
    { flowMeasurement: { measuredValue: 0, minMeasuredValue: 0, maxMeasuredValue: 1_000 } },
    options,
  );
}

/** How exactly the metering plug measures `type`: one range, to 1 %. */
const accuracyOf = (measurementType: number, rangeMax: number) => ({
  measurementType,
  measured: true,
  minMeasuredValue: 0,
  maxMeasuredValue: rangeMax,
  accuracyRanges: [{ rangeMin: 0, rangeMax, percentMax: 100 }],
});

const measurement = (power: number | null, energy: number | null): ClusterValues => ({
  electricalPowerMeasurement: { activePower: power },
  electricalEnergyMeasurement: { cumulativeEnergyImported: energy === null ? null : { energy } },
});

export type VirtualPowerMeter = VirtualNode & {
  /** Sets the active power (mW) and the lifetime counter (mWh), null for one the plug cannot tell. */
  measure(power: number | null, energy: number | null): Promise<void>;
};

/** A plug that measures: On/Off, active power in mW and a lifetime counter of imported energy in mWh. */
export async function startVirtualPowerMeter(
  storageDir: string,
  port: number,
  options: VirtualDeviceOptions = {},
): Promise<VirtualPowerMeter> {
  const started = await start(
    storageDir,
    port,
    {
      name: 'Virtual power meter',
      serial: 'virtual-power-meter',
      productId: 0x802a,
      deviceType: OnOffPlugInUnitDevice.deviceType,
    },
    OnOffPlugInUnitDevice.with(
      ElectricalPowerMeasurementServer.with('AlternatingCurrent'),
      ElectricalEnergyMeasurementServer.with('ImportedEnergy', 'CumulativeEnergy'),
    ),
    {
      electricalPowerMeasurement: {
        powerMode: ElectricalPowerMeasurement.PowerMode.Ac,
        numberOfMeasurementTypes: 1,
        accuracy: [accuracyOf(ElectricalPowerMeasurement.MeasurementType.ActivePower, 10_000_000)],
        activePower: 0,
      },
      electricalEnergyMeasurement: {
        accuracy: accuracyOf(ElectricalPowerMeasurement.MeasurementType.ElectricalEnergy, 1_000_000_000_000),
        cumulativeEnergyImported: { energy: 0 },
      },
    },
    options,
  );
  return Object.assign(started, {
    measure: (power: number | null, energy: number | null) => started.set(measurement(power, energy)),
  });
}
