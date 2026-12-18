// What an observed device is heard through: the MQTT server of an MQTT device, or the HTTP requests somebody looks at
// of an HTTP device.
import type { CustomDeviceStateValue } from '@attraccess/application-models';
import type { DeviceEventOccurrence, DeviceHealthState, DeviceReading } from '@attraccess/plugins-backend-sdk';

export interface Verdict {
  /** Null: not known yet. */
  works: boolean | null;
  health: DeviceHealthState;
  reason: string | null;
}

/** New values of a source. `live`: they were seen changing as it happened. */
export interface SourceUpdate {
  changes: readonly StateValue[];
  live: boolean;
}

export interface StateValue {
  state: CustomDeviceStateValue;
  reading: DeviceReading;
}

export interface DeviceSource {
  /** Begins to hear the device. `keys`: the states somebody looks at; `health`: whether its health is looked at, too. */
  open(keys: ReadonlySet<string>, health: boolean): void;
  /** What is looked at has changed. */
  look(keys: ReadonlySet<string>, health: boolean): void;
  verdicts(): Verdict[];
  /** Every state of the source as it is now. */
  readings(): StateValue[];
  /** The events the source keeps for whoever listens late. */
  kept(): DeviceEventOccurrence[];
  release(): void;
}

/** What a source tells about the device it hears. */
export interface SourceListener {
  /** Whether the source works may have changed, and these values did. The source answers with both already. */
  changed(...updates: SourceUpdate[]): void;
  event(occurrence: DeviceEventOccurrence): void;
}

const BEST_FIRST: readonly DeviceHealthState[] = ['reachable', 'faulted', 'stale', 'unknown', 'unreachable'];

/**
 * The device as a whole: heard while any source works, because one that still works must go on telling values. Null
 * while that is not known yet.
 */
export function judged(verdicts: readonly Verdict[]): Verdict {
  if (verdicts.length === 0) return { works: true, health: 'unknown', reason: null };
  const works = verdicts.some((verdict) => verdict.works)
    ? true
    : verdicts.some((verdict) => verdict.works === null)
      ? null
      : false;
  const counted = verdicts.filter((verdict) => verdict.works === works);
  const best = BEST_FIRST.map((health) => counted.find((verdict) => verdict.health === health)).find(Boolean);
  return { works, health: best?.health ?? 'unknown', reason: best?.reason ?? null };
}
