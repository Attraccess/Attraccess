// Resets and wraps of a cumulative energy counter, detected when a report arrives (the state row keeps only the last
// value). A counter that goes down, or that names a new start, was reset; one that falls from the top half of its
// range wrapped. Either is kept as a `counterEvent` with the value before it: nothing here ever yields a
// negative delta.
import { energyMilliwattHours, toKilowattHours } from './electrical';
import type { CounterEvent } from './types';
import { toInteger } from './values';

/**
 * A counter at or above this that falls has wrapped rather than been reset: 2^61, half the Matter energy range (the
 * Energy Measurement struct caps `energy` at 2^62 mWh, so a conformant device wraps there, below the int64 limit).
 */
export const WRAP_THRESHOLD = 2n ** 61n;

type Start = { startTimestamp?: unknown; startSystime?: unknown };

/**
 * Both reports name a start, and it differs. Each field is compared only when both reports carry it, so a device that
 * gains UTC time (and adds `startTimestamp` next to `startSystime`) has not been reset.
 */
function startChanged(previous: unknown, next: unknown): boolean {
  const before = previous as Start;
  const after = next as Start;
  return (['startTimestamp', 'startSystime'] as const).some((field) => {
    const a = toInteger(before[field]);
    const b = toInteger(after[field]);
    return a !== null && b !== null && a !== b;
  });
}

/** The reset or wrap between two reports of a cumulative counter, or null when it simply went on counting. */
export function detectCounterEvent(previous: unknown, next: unknown, observedAt: string): CounterEvent | null {
  const before = energyMilliwattHours(previous);
  const after = energyMilliwattHours(next);
  if (before === null || after === null) return null;
  const previousValue = toKilowattHours(before);
  if (startChanged(previous, next)) return { kind: 'reset', previousValue, at: observedAt };
  if (after >= before) return null;
  return { kind: before >= WRAP_THRESHOLD ? 'wrap' : 'reset', previousValue, at: observedAt };
}

/** The state keys of the cumulative energy counters, whose reports are checked for resets and wraps. */
export const CUMULATIVE_ENERGY_STATE_KEYS: ReadonlySet<string> = new Set([
  'electricalEnergyMeasurement.cumulativeEnergyImported',
  'electricalEnergyMeasurement.cumulativeEnergyExported',
]);
