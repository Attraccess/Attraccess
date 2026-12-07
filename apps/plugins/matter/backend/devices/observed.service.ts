// The values last seen on the live stream, in memory only, for what a single report cannot tell: that a lock moved
// without Attraccess, that a cumulative energy counter restarted or wrapped, and a lock's last alarm and last change.
// Forgotten on a restart (the history keeps the audited facts).
import type { DeviceEventPayload, DeviceStatePayload } from '@attraccess/matter-contract';
import { Injectable } from '@nestjs/common';
import type { CounterEvent } from '../../shared/profiles';
import { CUMULATIVE_ENERGY_STATE_KEYS, detectCounterEvent, type EndpointActivity } from '../profiles/normalize';
import { stateKeyFor } from './profile';
import { nodeKey } from './subject';

/** Remembered values are bounded; the oldest are forgotten first. */
const MAX_VALUES = 20_000;

export type Observation = { stateKey: string; previous: unknown };

const DOOR_LOCK = 0x0101;
/** DoorLock events: DoorLockAlarm, LockOperation, LockOperationError. */
const LOCK_EVENT = { alarm: 0, lockOperation: 2, lockOperationError: 3 } as const;
/** DoorLock AlarmCodeEnum by value (2 is reserved). */
const ALARM_CODES = [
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
/** DoorLock OperationErrorEnum by value. */
const OPERATION_ERRORS = [
  'operationFailed',
  'invalidCredential',
  'disabledUserDenied',
  'restricted',
  'insufficientBattery',
] as const;

const codeOf = (names: readonly (string | undefined)[], value: unknown): string | undefined =>
  typeof value === 'number' && Number.isInteger(value) ? names[value] : undefined;

/** The alarm a lock event raises, `null` when it clears one (the lock operated), undefined when neither. */
function lockAlarmOf(event: DeviceEventPayload): string | null | undefined {
  if (event.clusterId !== DOOR_LOCK) return undefined;
  if (event.eventId === LOCK_EVENT.lockOperation) return null;
  if (event.eventId === LOCK_EVENT.alarm) return codeOf(ALARM_CODES, event.data?.alarmCode);
  if (event.eventId === LOCK_EVENT.lockOperationError) {
    return codeOf(OPERATION_ERRORS, event.data?.operationError) ?? 'operationFailed';
  }
  return undefined;
}

@Injectable()
export class MatterObservedValues {
  private readonly values = new Map<string, unknown>();
  private readonly counters = new Map<string, CounterEvent>();
  private readonly activities = new Map<string, EndpointActivity>();

  /**
   * Remembers a reported value. Returns the previous one when a live report changed it; null for a first value, an
   * unchanged one, and a subscription's first report (`priming`: nobody watched it change).
   */
  observe(payload: DeviceStatePayload): Observation | null {
    const stateKey = stateKeyFor(payload.clusterId, payload.attributeId);
    if (stateKey === null || payload.fault) return null;
    const key = this.key(payload.fabricId ?? '', payload.nodeId, payload.endpointId, stateKey);
    const known = this.values.has(key);
    const previous = this.values.get(key);
    this.values.delete(key);
    this.values.set(key, payload.value);
    if (this.values.size > MAX_VALUES) this.values.delete(this.values.keys().next().value as string);
    if (!known) return null;
    if (CUMULATIVE_ENERGY_STATE_KEYS.has(stateKey)) {
      const event = detectCounterEvent(previous, payload.value, payload.observedAt);
      if (event) this.counters.set(key, event);
    }
    const changed = JSON.stringify(previous) !== JSON.stringify(payload.value);
    return changed && payload.priming !== true && payload.source === 'subscription_report'
      ? { stateKey, previous }
      : null;
  }

  /** The last reset or wrap of a cumulative energy counter seen since the plugin started. */
  counterEvent(fabricId: string, nodeId: string, endpointId: number, stateKey: string): CounterEvent | null {
    return this.counters.get(this.key(fabricId, nodeId, endpointId, stateKey)) ?? null;
  }

  /** A lock's alarm or operation error stays until the lock next operates. */
  noteLockEvent(event: DeviceEventPayload): void {
    const code = lockAlarmOf(event);
    if (code === undefined) return;
    const at = event.systemTimestampMs ? new Date(event.systemTimestampMs).toISOString() : new Date().toISOString();
    this.update(event.fabricId ?? '', event.nodeId, event.endpointId, {
      lockAlarm: code === null ? null : { code, at },
    });
  }

  /** The lock state changed, by an Attraccess command or by something else. */
  noteLockChange(payload: DeviceStatePayload, source: 'attraccess' | 'external'): void {
    this.update(payload.fabricId ?? '', payload.nodeId, payload.endpointId, {
      lockLastChange: { source, at: payload.observedAt },
    });
  }

  /** When the battery notifier last detected a replacement or recharge (it keeps the stored value). */
  noteBatteryReplaced(fabricId: string, nodeId: string, endpointId: number, at: string | null): void {
    if (at === null && !this.activities.has(this.key(fabricId, nodeId, endpointId, ''))) return;
    this.update(fabricId, nodeId, endpointId, { batteryReplacedAt: at });
  }

  /** What the plugin saw happen on an endpoint, for its derived values. */
  activity(fabricId: string, nodeId: string, endpointId: number): EndpointActivity | null {
    return this.activities.get(this.key(fabricId, nodeId, endpointId, '')) ?? null;
  }

  private update(fabricId: string, nodeId: string, endpointId: number, change: EndpointActivity) {
    const key = this.key(fabricId, nodeId, endpointId, '');
    const next = { ...this.activities.get(key), ...change };
    this.activities.delete(key);
    this.activities.set(key, next);
    if (this.activities.size > MAX_VALUES) this.activities.delete(this.activities.keys().next().value as string);
  }

  private key(fabricId: string, nodeId: string, endpointId: number, stateKey: string) {
    return `${nodeKey(fabricId, nodeId)}:${endpointId}:${stateKey}`;
  }
}
