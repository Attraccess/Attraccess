// The values last seen on the live stream, in memory only, for the two things a single report cannot tell: that a lock
// moved without Attraccess, and that a cumulative energy counter restarted or wrapped. Forgotten on a restart.
import type { DeviceStatePayload } from '@attraccess/matter-contract';
import { Injectable } from '@nestjs/common';
import type { CounterEvent } from '../../shared/profiles';
import { CUMULATIVE_ENERGY_STATE_KEYS, detectCounterEvent } from '../profiles/normalize';
import { stateKeyFor } from './profile';
import { nodeKey } from './subject';

/** Remembered values are bounded; the oldest are forgotten first. */
const MAX_VALUES = 20_000;

export type Observation = { stateKey: string; previous: unknown };

@Injectable()
export class MatterObservedValues {
  private readonly values = new Map<string, unknown>();
  private readonly counters = new Map<string, CounterEvent>();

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

  private key(fabricId: string, nodeId: string, endpointId: number, stateKey: string) {
    return `${nodeKey(fabricId, nodeId)}:${endpointId}:${stateKey}`;
  }
}
