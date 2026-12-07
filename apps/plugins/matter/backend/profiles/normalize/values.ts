// Building blocks of the value normalizers. A normalizer never throws: whatever the device sent, the result is a
// value or an explicit unknown with its reason, and the raw value stays in the provenance for Diagnostics.
import type { ClusterName, Unit } from '../../../shared/profiles';
import type { CapabilityValueState, Constraints, HealthState, UnknownReason, ValueQuality } from './types';

export type Normalized = {
  value: number | boolean | string | null;
  unknownReason: UnknownReason | null;
  /** Narrower constraints than the catalogue's, from what the device reports (MinMeasuredValue). */
  constraints?: Constraints | null;
  period?: CapabilityValueState['period'];
  /** The unit, when another value names it (a concentration's MeasurementUnit). */
  unit?: Unit | null;
  /** When a derived value was observed (the lock's last change), when it is not the node's health. */
  observedAt?: string | null;
};

/** Another value's raw reading by value key: `undefined` when the device never reported it. */
export type ReadingOf = (valueKey: string) => unknown;

/** What the plugin observed on the endpoint besides its attributes: lock events and battery replacements. */
export type EndpointActivity = {
  /** The last lock alarm or operation error the device sent, until the lock next operates. */
  lockAlarm?: { code: string; at: string } | null;
  /** Who last changed the lock state, as far as the plugin can tell. */
  lockLastChange?: { source: 'attraccess' | 'external'; at: string } | null;
  /** When the battery notifier last saw the battery replaced or recharged. */
  batteryReplacedAt?: string | null;
};

export type NormalizeContext = {
  health: { state: HealthState } | null;
  /** The quality of every reported value of the endpoint. */
  qualities: readonly (ValueQuality | null)[];
  /** The feature bits the endpoint's server cluster has set (none when it does not have the cluster). */
  features?: (cluster: ClusterName) => readonly string[];
  activity?: EndpointActivity | null;
};

export type ValueNormalizer = (raw: unknown, read: ReadingOf, context: NormalizeContext) => Normalized;

export const known = (value: number | boolean | string): Normalized => ({ value, unknownReason: null });
export const unknown = (reason: UnknownReason): Normalized => ({ value: null, unknownReason: reason });

/** Handles the two unknowns every attribute shares: never reported, and `null` from the device. */
export const reported =
  (normalize: (raw: NonNullable<unknown>, read: ReadingOf) => Normalized): ValueNormalizer =>
  (raw, read) => {
    if (raw === undefined) return unknown('not_reported');
    if (raw === null) return unknown('null_from_device');
    return normalize(raw, read);
  };

/**
 * An integer from a JSON number or, for 64-bit values beyond 2^53, the decimal string the sidecar sends. Anything
 * else (a fraction, other text, an object) is null: malformed.
 */
export function toInteger(raw: unknown): bigint | null {
  if (typeof raw === 'number') return Number.isSafeInteger(raw) ? BigInt(raw) : null;
  if (typeof raw === 'string' && /^-?\d{1,20}$/.test(raw)) return BigInt(raw);
  return null;
}

/** An integer in `[min, max]` divided by `divisor`, or the reason it is unknown. */
export function scaledInteger(raw: unknown, divisor: number, range?: { min: bigint; max: bigint }): Normalized {
  const integer = toInteger(raw);
  if (integer === null) return unknown('malformed');
  if (range && (integer < range.min || integer > range.max)) return unknown('out_of_range');
  return known(Number(integer) / divisor);
}

export const booleanValue: ValueNormalizer = reported((raw) =>
  typeof raw === 'boolean' ? known(raw) : unknown('malformed'),
);
