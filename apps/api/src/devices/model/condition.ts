// When a reported value starts a flow: pure decisions over what a trigger node knows about its value. A crossing is one
// start, whatever number of readings follow on the same side, and the first value ever seen is a baseline.
import type { DeviceValue } from '@attraccess/plugins-backend-sdk';

export type StartRule =
  /** `cumulative`: a counter. When it drops it was reset, which only moves the value changes are measured from. */
  | { kind: 'any'; minimumChange: number; cumulative?: boolean }
  | { kind: 'becomes'; equals: DeviceValue }
  | { kind: 'above' | 'below'; limit: number; hysteresis: number };

/** `current`: found by asking (a first value, a reconnect), not seen changing. */
export type Observation = 'live' | 'current';

export type Memory = {
  /** The last known value; null when the device has nothing to show yet (no alarm so far). */
  last: DeviceValue | null;
  /** For any change: the value the change is measured from. */
  reference: DeviceValue | null;
  /** For a condition: whether meeting it would start the flow again. */
  ready: boolean;
};

export type Start = { previousValue: DeviceValue | null; observation: Observation };

/** Takes the binary noise out of sums of decimals: 0.3 - 0.1 is 0.2. */
const clean = (value: number): number => Number(value.toPrecision(12));

function changed(rule: Extract<StartRule, { kind: 'any' }>, from: DeviceValue | null, to: DeviceValue | null): boolean {
  if (to === null || from === to) return false;
  if (typeof from !== 'number' || typeof to !== 'number') return true;
  return clean(Math.abs(to - from)) >= rule.minimumChange;
}

const dropped = (memory: Memory | null, value: DeviceValue | null): boolean =>
  typeof value === 'number' && typeof memory?.last === 'number' && value < memory.last;

const isMet = (rule: Exclude<StartRule, { kind: 'any' }>, value: DeviceValue | null): boolean => {
  if (rule.kind === 'becomes') return value === rule.equals;
  if (typeof value !== 'number') return false;
  return rule.kind === 'above' ? value > rule.limit : value < rule.limit;
};

/** Whether a value lets the flow start again: for a limit, only back past the limit by the hysteresis. */
const isReset = (rule: Exclude<StartRule, { kind: 'any' }>, value: DeviceValue | null): boolean => {
  if (rule.kind === 'becomes') return value !== rule.equals;
  if (typeof value !== 'number') return false;
  return rule.kind === 'above'
    ? value <= clean(rule.limit - rule.hysteresis)
    : value >= clean(rule.limit + rule.hysteresis);
};

interface Circumstances {
  live: boolean;
  startOnCurrent: boolean;
  /** The minimum interval since the last start is not over: nothing starts, and the next value is judged again. */
  paused?: boolean;
}

interface Verdict {
  memory: Memory;
  start: Start | null;
  /** A crossing waits for the end of the interval: judge the value of then again. */
  held?: boolean;
}

const observationOf = (memory: Memory | null, { live }: Circumstances): Observation =>
  live && memory ? 'live' : 'current';

/** Whether a value seen like this may start the flow at all. */
const mayStart = (memory: Memory | null, circumstances: Circumstances): boolean =>
  circumstances.startOnCurrent || observationOf(memory, circumstances) === 'live';

function judgeChange(
  rule: Extract<StartRule, { kind: 'any' }>,
  memory: Memory | null,
  value: DeviceValue | null,
  circumstances: Circumstances,
): Verdict {
  const baseline: Verdict = { memory: { last: value, reference: value, ready: true }, start: null };
  // A first value has nothing it could differ from.
  if (memory === null || (rule.cumulative && dropped(memory, value))) return baseline;
  // The known value once more (a device that answers again, a renewed subscription): changes are still measured from
  // where they were, or a value that drifts slowly would never start anything.
  if (!circumstances.live && value === memory.last) return { memory, start: null };
  if (!mayStart(memory, circumstances)) return baseline;
  if (changed(rule, memory.reference, value) && !circumstances.paused) {
    const observation = observationOf(memory, circumstances);
    return { ...baseline, start: { previousValue: memory.reference, observation } };
  }
  return value === null ? baseline : { memory: { last: value, reference: memory.reference, ready: true }, start: null };
}

function judgeCondition(
  rule: Exclude<StartRule, { kind: 'any' }>,
  memory: Memory | null,
  value: DeviceValue | null,
  circumstances: Circumstances,
): Verdict {
  const met = isMet(rule, value);
  const ready = memory?.ready ?? true;
  const due = met && ready && mayStart(memory, circumstances);
  // A crossing held back by the interval still counts while the value stays on that side.
  const held = due && circumstances.paused === true;
  const previousValue = memory?.last ?? null;
  return {
    memory: {
      // The start that is still to come says which value the crossing came from.
      last: held ? previousValue : value,
      reference: null,
      ready: met ? held : ready || isReset(rule, value),
    },
    start: due && !held ? { previousValue, observation: observationOf(memory, circumstances) } : null,
    held,
  };
}

/**
 * Judges one known value. `live`: the value was seen changing. `startOnCurrent`: the node opted into starting on a value
 * found by a first or a renewed observation. Without a memory the value is a baseline.
 */
export const judge = (
  rule: StartRule,
  memory: Memory | null,
  value: DeviceValue | null,
  circumstances: Circumstances,
): Verdict =>
  rule.kind === 'any'
    ? judgeChange(rule, memory, value, circumstances)
    : judgeCondition(rule, memory, value, circumstances);

/** What a wait waits for. */
export type WaitCondition =
  { kind: 'equals'; equals: DeviceValue } | { kind: 'above'; limit: number } | { kind: 'below'; limit: number };

export function meets(condition: WaitCondition, value: DeviceValue): boolean {
  if (condition.kind !== 'equals') {
    if (typeof value !== 'number') return false;
    return condition.kind === 'above' ? value > condition.limit : value < condition.limit;
  }
  return typeof value === 'number' && typeof condition.equals === 'number'
    ? clean(value) === clean(condition.equals)
    : value === condition.equals;
}
