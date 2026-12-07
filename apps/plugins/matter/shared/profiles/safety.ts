// Read-only safety sensors: smoke and CO alarms, and Boolean State read by device type as a leak, rain or frost
// detector. Their alarms stand out on the device page and in the device list.
import { DEVICE_TYPE } from './clusters';
import { defineProfile, type ProfileDefinition, type ValueDefinition } from './types';

const s = 'profiles.smokeCoAlarm';
/** Smoke CO Alarm AlarmStateEnum, by wire value. */
export const ALARM_STATES = ['normal', 'warning', 'critical'] as const;
/** Smoke CO Alarm ExpressedStateEnum, by wire value. */
export const EXPRESSED_STATES = [
  'normal',
  'smokeAlarm',
  'coAlarm',
  'batteryAlert',
  'testing',
  'hardwareFault',
  'endOfService',
  'interconnectSmoke',
  'interconnectCo',
] as const;

const alarmState = (key: 'smokeState' | 'coState' | 'batteryAlert', feature?: string): ValueDefinition => ({
  key,
  type: 'enum',
  unit: null,
  labelKey: `${s}.values.${key}`,
  sources: [{ cluster: 'smokeCoAlarm', attribute: key }],
  presence: feature ? 'required' : 'expected',
  ...(feature ? { requiresFeatures: [feature] } : {}),
  constraints: { enum: ALARM_STATES },
  ...(feature ? { alarm: ['warning', 'critical'] } : { attention: ['warning', 'critical'] }),
});

const flag = (key: 'testInProgress' | 'hardwareFaultAlert'): ValueDefinition => ({
  key,
  type: 'boolean',
  unit: null,
  labelKey: `${s}.values.${key}`,
  sources: [{ cluster: 'smokeCoAlarm', attribute: key }],
  presence: 'expected',
  attention: [true],
});

export const SMOKE_CO_ALARM_PROFILE = defineProfile({
  key: 'smokeCoAlarm',
  group: 'sensor',
  labelKey: `${s}.label`,
  descriptionKey: `${s}.description`,
  clusters: { required: ['smokeCoAlarm'], anyOf: [] },
  understoodFeatures: { smokeCoAlarm: ['smokeAlarm', 'coAlarm'] },
  variants: [{ key: 'smokeCoAlarm', labelKey: `${s}.variants.smokeCoAlarm`, deviceTypes: [DEVICE_TYPE.smokeCoAlarm] }],
  values: [
    {
      key: 'expressedState',
      type: 'enum',
      unit: null,
      labelKey: `${s}.values.expressedState`,
      sources: [{ cluster: 'smokeCoAlarm', attribute: 'expressedState' }],
      presence: 'required',
      constraints: { enum: EXPRESSED_STATES },
      alarm: ['smokeAlarm', 'coAlarm', 'interconnectSmoke', 'interconnectCo'],
      attention: ['batteryAlert', 'hardwareFault', 'endOfService', 'testing'],
    },
    alarmState('smokeState', 'smokeAlarm'),
    alarmState('coState', 'coAlarm'),
    alarmState('batteryAlert'),
    flag('testInProgress'),
    flag('hardwareFaultAlert'),
    {
      key: 'endOfServiceAlert',
      type: 'enum',
      unit: null,
      labelKey: `${s}.values.endOfServiceAlert`,
      sources: [{ cluster: 'smokeCoAlarm', attribute: 'endOfServiceAlert' }],
      presence: 'expected',
      constraints: { enum: ['normal', 'expired'] },
      attention: ['expired'],
    },
  ],
  primaryValue: 'expressedState',
  commands: [],
  safetyClass: 'non_safety',
});

/** Boolean State on a leak, rain or frost detector: `true` means detected. */
function detector(key: 'leak' | 'rain' | 'freeze', deviceType: number): ProfileDefinition {
  return defineProfile({
    key,
    group: 'sensor',
    labelKey: `profiles.${key}.label`,
    descriptionKey: `profiles.${key}.description`,
    clusters: { required: ['booleanState'], anyOf: [] },
    understoodFeatures: {},
    variants: [],
    requiredDeviceTypes: [deviceType],
    values: [
      {
        key: 'detected',
        type: 'boolean',
        unit: null,
        labelKey: `profiles.${key}.values.detected`,
        sources: [{ cluster: 'booleanState', attribute: 'stateValue' }],
        presence: 'required',
        alarm: [true],
      },
    ],
    primaryValue: 'detected',
    commands: [],
    safetyClass: 'non_safety',
  });
}

export const LEAK_PROFILE = detector('leak', DEVICE_TYPE.waterLeakDetector);
export const RAIN_PROFILE = detector('rain', DEVICE_TYPE.rainSensor);
export const FREEZE_PROFILE = detector('freeze', DEVICE_TYPE.waterFreezeDetector);
