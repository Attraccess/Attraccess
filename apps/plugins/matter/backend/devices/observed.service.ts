// The values last seen on the live stream, in memory only, for what a single report cannot tell: that a lock moved
// without Attraccess, that a cumulative energy counter restarted or wrapped, and a lock's last alarm and last change.
// Forgotten on a restart (the history keeps the audited facts).
import type { DeviceEventPayload, DeviceStatePayload } from '@attraccess/matter-contract';
import { Injectable } from '@nestjs/common';
import {
  CLUSTER,
  LOCK_ALARM_CODES,
  LOCK_EVENTS,
  LOCK_OPERATION_ERRORS,
  type CounterEvent,
} from '../../shared/profiles';
import { CUMULATIVE_ENERGY_STATE_KEYS, detectCounterEvent, type EndpointActivity } from '../profiles/normalize';
import { stateKeyFor } from './profile';
import { nodeKey } from './subject';

/** Remembered values are bounded; the oldest are forgotten first. */
const MAX_VALUES = 20_000;
/**
 * A LockOperation event that says for sure who operated a lock outranks the lock state report of the same change, which
 * arrives within moments of it: in this time after the event, a report does not replace its last change.
 */
export const LOCK_EVENT_PRECEDENCE_MS = 10_000;

/**
 * What the plugin knows about an endpoint besides its attributes changed. `at` is when the plugin heard of it; `live` is false when
 * the plugin was only told about it afterwards (a priming report, a recovery read, what the last run stored).
 */
export type ActivityChange = {
  fabricId: string;
  nodeId: string;
  endpointId: number;
  before: EndpointActivity | null;
  after: EndpointActivity;
  at: string | null;
  live: boolean;
};

export type Observation = { stateKey: string; previous: unknown };

const codeOf = (names: readonly (string | undefined)[], value: unknown): string | undefined =>
  typeof value === 'number' && Number.isInteger(value) ? names[value] : undefined;

/** The alarm a lock event raises, `null` when it clears one (the lock operated), undefined when neither. */
function lockAlarmOf(event: DeviceEventPayload): string | null | undefined {
  if (event.clusterId !== CLUSTER.doorLock) return undefined;
  if (event.eventId === LOCK_EVENTS.lockOperation) return null;
  if (event.eventId === LOCK_EVENTS.alarm) return codeOf(LOCK_ALARM_CODES, event.data?.alarmCode);
  if (event.eventId === LOCK_EVENTS.lockOperationError) {
    return codeOf(LOCK_OPERATION_ERRORS, event.data?.operationError) ?? 'operationFailed';
  }
  return undefined;
}

@Injectable()
export class MatterObservedValues {
  private readonly values = new Map<string, unknown>();
  private readonly counters = new Map<string, CounterEvent>();
  private readonly activities = new Map<string, EndpointActivity>();
  /** When (the plugin's clock) a lock event last gave an endpoint's last change. */
  private readonly lockEventChanges = new Map<string, number>();
  private readonly activityListeners = new Set<(change: ActivityChange) => void>();

  /** Told of every change of an endpoint's activity, in order. */
  onActivity(listener: (change: ActivityChange) => void): () => void {
    this.activityListeners.add(listener);
    return () => this.activityListeners.delete(listener);
  }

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
    // `systemTimestampMs` counts from the device's boot, not a wall clock: without a device time, when it arrived.
    const at = event.deviceTimestamp ?? event.receivedAt;
    this.update(
      event.fabricId ?? '',
      event.nodeId,
      event.endpointId,
      { lockAlarm: code === null ? null : { code, at } },
      { at: event.receivedAt, live: event.source === 'subscription' && !event.priming },
    );
  }

  /**
   * The lock state changed (a LockOperation `event`, or a `report`), by an Attraccess command or by something else. A
   * report moments after an event is the same change: the event's word stands.
   */
  noteLockChange(
    at: { fabricId?: string; nodeId: string; endpointId: number },
    source: 'attraccess' | 'external',
    observedAt: string,
    by: 'event' | 'report',
    /** When it was heard of, by the sidecar's clock: a lock's own clock may be off. */
    receivedAt = observedAt,
  ): void {
    const key = this.key(at.fabricId ?? '', at.nodeId, at.endpointId, '');
    const now = Date.now();
    if (by === 'report' && now - (this.lockEventChanges.get(key) ?? -Infinity) < LOCK_EVENT_PRECEDENCE_MS) return;
    if (by === 'event') {
      this.lockEventChanges.delete(key);
      this.lockEventChanges.set(key, now);
      if (this.lockEventChanges.size > MAX_VALUES) {
        this.lockEventChanges.delete(this.lockEventChanges.keys().next().value as string);
      }
    }
    this.update(
      at.fabricId ?? '',
      at.nodeId,
      at.endpointId,
      { lockLastChange: { source, at: observedAt } },
      { at: receivedAt, live: true },
    );
  }

  /** When the battery notifier last detected a replacement or recharge (it keeps the stored value). */
  noteBatteryReplaced(fabricId: string, nodeId: string, endpointId: number, at: string | null): void {
    if (at === null && !this.activities.has(this.key(fabricId, nodeId, endpointId, ''))) return;
    this.update(fabricId, nodeId, endpointId, { batteryReplacedAt: at }, { at, live: true });
  }

  /** What the plugin saw happen on an endpoint, for its derived values. */
  activity(fabricId: string, nodeId: string, endpointId: number): EndpointActivity | null {
    return this.activities.get(this.key(fabricId, nodeId, endpointId, '')) ?? null;
  }

  private update(
    fabricId: string,
    nodeId: string,
    endpointId: number,
    change: EndpointActivity,
    when: Pick<ActivityChange, 'at' | 'live'>,
  ) {
    const key = this.key(fabricId, nodeId, endpointId, '');
    const before = this.activities.get(key) ?? null;
    const next = { ...before, ...change };
    this.activities.delete(key);
    this.activities.set(key, next);
    if (this.activities.size > MAX_VALUES) this.activities.delete(this.activities.keys().next().value as string);
    for (const listener of this.activityListeners) {
      listener({ fabricId, nodeId, endpointId, before, after: next, ...when });
    }
  }

  private key(fabricId: string, nodeId: string, endpointId: number, stateKey: string) {
    return `${nodeKey(fabricId, nodeId)}:${endpointId}:${stateKey}`;
  }
}
