// One value as the flow nodes pass it on, from the same normalized capability state the device page shows. Unknown,
// stale and unreachable are explicit: `value` is then null, never 0, and the last known value stands apart from it.
import type { HealthState } from '../../shared/devices';
import type { CapabilityValueState, Freshness, Unit, UnknownReason, ValueQuality } from '../../shared/profiles';
import type { Value } from './condition';
import { isComputed, type OfferedValue } from './offers';

export type ReadingSource = 'device_read' | 'subscription' | 'derived';
export type UnavailableReason = UnknownReason | 'stale' | 'device_unreachable' | 'timeout' | 'sidecar_unavailable';

export type Reading = {
  available: boolean;
  value: Value | null;
  unit: Unit | null;
  observedAt: string | null;
  freshness: Freshness;
  stale: boolean;
  quality: ValueQuality | null;
  source: ReadingSource;
  reason: UnavailableReason | null;
  lastKnown: { value: Value; observedAt: string | null } | null;
};

const FRESHNESS: Record<HealthState, Freshness> = {
  reachable: 'fresh',
  sleeping: 'fresh',
  faulted: 'fresh',
  stale: 'stale',
  unreachable: 'stale',
  unknown: 'unknown',
};

type Context = {
  health: HealthState;
  /** A bridge says it cannot reach the part: what it still answers for it is from its own memory. */
  partUnreachable?: boolean;
  /** The value itself was just reported or read, so it is fresh. */
  confirmed?: boolean;
  /** When the value's attribute was observed, null when nobody knows; by default the node's last report. */
  observedAt?: string | null;
  source?: ReadingSource;
};

function freshnessOf(
  offered: OfferedValue,
  state: CapabilityValueState,
  { health, confirmed, partUnreachable }: Context,
): Freshness {
  if (partUnreachable && !isComputed(offered.value)) return 'stale';
  // A value that just arrived is current, whatever the node's health said before it.
  if (confirmed) return 'fresh';
  if (offered.value.derive === 'reachable') return health === 'unreachable' ? 'fresh' : FRESHNESS[health];
  return isComputed(offered.value) ? state.freshness : FRESHNESS[health];
}

function reasonOf(
  state: CapabilityValueState,
  freshness: Freshness,
  { health, partUnreachable }: Context,
): UnavailableReason | null {
  if (state.value === null) return state.unknownReason ?? 'not_reported';
  if (freshness === 'fresh') return null;
  return partUnreachable || health === 'unreachable' ? 'device_unreachable' : 'stale';
}

export function readingOf(offered: OfferedValue, state: CapabilityValueState, context: Context): Reading {
  const freshness = freshnessOf(offered, state, context);
  const reason = reasonOf(state, freshness, context);
  const observedAt = (context.observedAt === undefined ? state.observedAt : context.observedAt) || null;
  return {
    available: reason === null,
    value: reason === null ? state.value : null,
    unit: state.unit,
    observedAt,
    freshness,
    stale: freshness === 'stale' || reason === 'stale',
    quality: state.quality ?? (reason === null ? 'good' : null),
    source: isComputed(offered.value) ? 'derived' : (context.source ?? 'subscription'),
    reason,
    lastKnown: reason !== null && state.value !== null ? { value: state.value, observedAt } : null,
  };
}

/** Turns a reading into one that is not available, keeping what was known as the last known value. */
export function unavailable(reading: Reading | null, reason: UnavailableReason, unit: Unit | null = null): Reading {
  const lastKnown =
    reading?.lastKnown ??
    (reading && reading.value !== null ? { value: reading.value, observedAt: reading.observedAt } : null);
  return {
    available: false,
    value: null,
    unit: reading?.unit ?? unit,
    observedAt: null,
    freshness: reading?.stale ? 'stale' : 'unknown',
    stale: reading?.stale ?? false,
    quality: null,
    source: reading?.source ?? 'subscription',
    reason,
    lastKnown,
  };
}
