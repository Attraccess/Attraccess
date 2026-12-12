// When a reported value starts a flow: pure decisions over what a trigger node knows about its value. A crossing is one
// start, whatever number of readings follow on the same side, and the first value ever seen is a baseline.
export type Value = number | boolean | string;

export type StartRule =
  | { kind: 'any'; minimumChange: number }
  | { kind: 'becomes'; equals: Value }
  | { kind: 'above' | 'below'; limit: number; hysteresis: number };

/** `current`: found by asking (a first value, a reconnect), not seen changing. */
export type Observation = 'live' | 'current';

export type Memory = {
  /** The last known value; null when the device has nothing to show yet (no alarm so far). */
  last: Value | null;
  /** For any change: the value the change is measured from. */
  reference: Value | null;
  /** For a condition: whether meeting it would start the flow again. */
  ready: boolean;
};

export type Start = { previousValue: Value | null; observation: Observation };

/** Takes the binary noise out of sums of decimals: 0.3 - 0.1 is 0.2. */
const clean = (value: number): number => Number(value.toPrecision(12));

function changed(rule: Extract<StartRule, { kind: 'any' }>, from: Value | null, to: Value | null): boolean {
  if (to === null || from === to) return false;
  if (typeof from !== 'number' || typeof to !== 'number') return true;
  return clean(Math.abs(to - from)) >= rule.minimumChange;
}

const isMet = (rule: Exclude<StartRule, { kind: 'any' }>, value: Value | null): boolean => {
  if (rule.kind === 'becomes') return value === rule.equals;
  if (typeof value !== 'number') return false;
  return rule.kind === 'above' ? value > rule.limit : value < rule.limit;
};

/** Whether a value lets the flow start again: for a limit, only back past the limit by the hysteresis. */
const isReset = (rule: Exclude<StartRule, { kind: 'any' }>, value: Value | null): boolean => {
  if (rule.kind === 'becomes') return value !== rule.equals;
  if (typeof value !== 'number') return false;
  return rule.kind === 'above'
    ? value <= clean(rule.limit - rule.hysteresis)
    : value >= clean(rule.limit + rule.hysteresis);
};

/**
 * Judges one known value. `live`: the value was seen changing. `startOnCurrent`: the node opted into starting on a value
 * found by a first or a renewed observation. Without a memory the value is a baseline.
 */
export function judge(
  rule: StartRule,
  memory: Memory | null,
  value: Value | null,
  { live, startOnCurrent }: { live: boolean; startOnCurrent: boolean },
): { memory: Memory; start: Start | null } {
  const observation: Observation = live && memory ? 'live' : 'current';
  const allowed = observation === 'live' || startOnCurrent;
  if (rule.kind === 'any') {
    // The known value once more (a device that answers again, a renewed subscription): changes are still measured from
    // where they were, or a value that drifts slowly would never start anything.
    if (memory && !live && value === memory.last) return { memory, start: null };
    // A first value has nothing it could differ from.
    const starts = memory !== null && allowed && changed(rule, memory.reference, value);
    const keeps = memory !== null && allowed && !starts && value !== null;
    return {
      memory: { last: value, reference: keeps ? memory.reference : value, ready: true },
      start: starts ? { previousValue: memory.reference, observation } : null,
    };
  }
  const met = isMet(rule, value);
  const ready = memory?.ready ?? true;
  const starts = met && ready && allowed;
  return {
    memory: { last: value, reference: null, ready: met ? false : memory === null || isReset(rule, value) || ready },
    start: starts ? { previousValue: memory?.last ?? null, observation } : null,
  };
}

/** What a wait waits for. */
export type WaitCondition =
  { kind: 'equals'; equals: Value } | { kind: 'above'; limit: number } | { kind: 'below'; limit: number };

export function meets(condition: WaitCondition, value: Value): boolean {
  if (condition.kind !== 'equals') {
    if (typeof value !== 'number') return false;
    return condition.kind === 'above' ? value > condition.limit : value < condition.limit;
  }
  return typeof value === 'number' && typeof condition.equals === 'number'
    ? clean(value) === clean(condition.equals)
    : value === condition.equals;
}
