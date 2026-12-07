// The door lock profile (ATT-1548, rules approved 2026-12-07). Lock, Unlock and, with the `unbolting` feature, Unbolt.
// "Unlocked" is only ever what LockState reports: a command is confirmed by the report, never by its acceptance. Users,
// PINs, credentials and schedules are not managed here, and a lock that requires a PIN for remote operation refuses
// Unlock and Unbolt: Attraccess never stores or sends a PIN.
import { COMMAND, DEVICE_TYPE } from './clusters';
import { defineProfile } from './types';

const p = 'profiles.doorLock';

/** DoorLock LockStateEnum, by wire value. */
export const LOCK_STATES = ['notFullyLocked', 'locked', 'unlocked', 'unlatched'] as const;
/** DoorLock DoorStateEnum, by wire value. */
export const DOOR_STATES = ['open', 'closed', 'jammed', 'forcedOpen', 'unspecifiedError', 'ajar'] as const;
/** What the lock can do now, derived from its health, its state and its alarms. */
export const LOCK_CONDITIONS = ['ok', 'jammed', 'asleep', 'offline'] as const;
/** Who last changed the lock: Attraccess's own command, or anything else (another app, a keypad, the knob). */
export const LOCK_CHANGES = ['attraccess', 'external'] as const;
/** DoorLock events by event ID: DoorLockAlarm, DoorStateChange, LockOperation, LockOperationError, LockUserChange. */
export const LOCK_EVENTS = {
  alarm: 0,
  doorStateChange: 1,
  lockOperation: 2,
  lockOperationError: 3,
  lockUserChange: 4,
} as const;
/** DoorLock AlarmCodeEnum, by wire value (2 is reserved). */
export const LOCK_ALARM_CODES = [
  'lockJammed',
  'lockFactoryReset',
  undefined,
  'lockRadioPowerCycled',
  'wrongCodeEntryLimit',
  'frontEsceutcheonRemoved',
  'doorForcedOpen',
  'doorAjar',
  'forcedUser',
] as const;
/** DoorLock OperationErrorEnum, by wire value. */
export const LOCK_OPERATION_ERRORS = [
  'operationFailed',
  'invalidCredential',
  'disabledUserDenied',
  'restricted',
  'insufficientBattery',
] as const;
/** DoorLock AlarmCodeEnum and OperationErrorEnum names the device page shows. */
export const LOCK_ALARMS = [
  ...LOCK_ALARM_CODES.filter((code): code is NonNullable<typeof code> => code !== undefined),
  ...LOCK_OPERATION_ERRORS,
] as const;

/** 30 s: a sleepy Thread lock may need longer than a mains device to answer. Still never retried. */
const LOCK_COMMAND_TIMEOUT_MS = 30_000;

export const DOOR_LOCK_PROFILE = defineProfile({
  key: 'doorLock',
  group: 'actuator',
  labelKey: `${p}.label`,
  descriptionKey: `${p}.description`,
  clusters: { required: ['doorLock'], anyOf: [] },
  understoodFeatures: { doorLock: ['doorPositionSensor', 'unbolting'] },
  variants: [{ key: 'doorLock', labelKey: `${p}.variants.doorLock`, deviceTypes: [DEVICE_TYPE.doorLock] }],
  values: [
    {
      key: 'lockState',
      type: 'enum',
      unit: null,
      labelKey: `${p}.values.lockState`,
      sources: [{ cluster: 'doorLock', attribute: 'lockState' }],
      presence: 'required',
      constraints: { enum: LOCK_STATES },
      attention: ['notFullyLocked'],
    },
    {
      key: 'condition',
      type: 'enum',
      unit: null,
      labelKey: `${p}.values.condition`,
      sources: [],
      presence: 'required',
      derive: 'lockCondition',
      constraints: { enum: LOCK_CONDITIONS },
      alarm: ['jammed'],
      attention: ['asleep', 'offline'],
    },
    {
      key: 'doorState',
      type: 'enum',
      unit: null,
      labelKey: `${p}.values.doorState`,
      sources: [{ cluster: 'doorLock', attribute: 'doorState' }],
      presence: 'expected',
      requiresFeatures: ['doorPositionSensor'],
      constraints: { enum: DOOR_STATES },
      // Only a jam is an alarm (the approved rules); a forced door asks for attention.
      alarm: ['jammed'],
      attention: ['forcedOpen', 'ajar', 'unspecifiedError'],
    },
    {
      key: 'lastAlarm',
      type: 'enum',
      unit: null,
      labelKey: `${p}.values.lastAlarm`,
      sources: [],
      presence: 'optional',
      derive: 'lockAlarm',
      constraints: { enum: LOCK_ALARMS },
      alarm: ['lockJammed'],
      attention: [...LOCK_ALARMS],
    },
    {
      key: 'lastChange',
      type: 'enum',
      unit: null,
      labelKey: `${p}.values.lastChange`,
      sources: [],
      presence: 'optional',
      derive: 'lockLastChange',
      constraints: { enum: LOCK_CHANGES },
      attention: ['external'],
    },
    {
      key: 'requirePinForRemoteOperation',
      type: 'boolean',
      unit: null,
      labelKey: `${p}.values.requirePinForRemoteOperation`,
      sources: [{ cluster: 'doorLock', attribute: 'requirePinForRemoteOperation' }],
      presence: 'optional',
      role: 'constraint',
    },
  ],
  primaryValue: 'lockState',
  commands: [
    {
      kind: 'invoke',
      id: 'lock',
      name: 'LockDoor',
      labelKey: `${p}.commands.lock`,
      cluster: 'doorLock',
      commandId: COMMAND.doorLock.lockDoor,
      args: [],
      control: 'button',
      timed: true,
      effect: { value: 'lockState', requested: { const: 1 } },
    },
    {
      kind: 'invoke',
      id: 'unlock',
      name: 'UnlockDoor',
      labelKey: `${p}.commands.unlock`,
      cluster: 'doorLock',
      commandId: COMMAND.doorLock.unlockDoor,
      args: [],
      control: 'button',
      timed: true,
      confirmation: 'unlock',
      effect: { value: 'lockState', requested: { const: 2 }, also: [3] },
      refusedWhen: { value: 'requirePinForRemoteOperation', equals: true, reason: 'pin_required' },
    },
    {
      kind: 'invoke',
      id: 'unbolt',
      name: 'UnboltDoor',
      labelKey: `${p}.commands.unbolt`,
      cluster: 'doorLock',
      commandId: COMMAND.doorLock.unboltDoor,
      args: [],
      control: 'button',
      timed: true,
      confirmation: 'unbolt',
      requiresFeatures: ['unbolting'],
      unsupportedLabelKey: `${p}.unboltNotSupported`,
      // Unbolting pulls the latch: the lock reports Unlatched, and many go on to Unlocked right after.
      effect: { value: 'lockState', requested: { const: 3 }, also: [2] },
      refusedWhen: { value: 'requirePinForRemoteOperation', equals: true, reason: 'pin_required' },
    },
  ],
  controlGroups: [
    { key: 'lock', labelKey: `${p}.groups.lock`, commands: ['lock', 'unlock', 'unbolt'], reflects: 'lockState' },
  ],
  safetyClass: 'physical_security',
  warning: 'physicalSecurity',
  commandTimeoutMs: LOCK_COMMAND_TIMEOUT_MS,
  outcomeLabels: { rejected: `${p}.outcome.blocked` },
});
