// One value as flows get it, from the same normalized capability state the device page shows. Unknown, stale and
// unreachable are explicit: `value` is then null, never 0, and the last known value stands apart from it.
import type { DeviceReading } from '@attraccess/plugins-backend-sdk';
import type { HealthState } from '../../shared/devices';
import { UNIT_SYMBOL, type CapabilityValueState, type Derivation, type Freshness } from '../../shared/profiles';
import { isComputed, type OfferedValue } from './offers';

const FRESHNESS: Record<HealthState, Freshness> = {
  reachable: 'fresh',
  sleeping: 'fresh',
  faulted: 'fresh',
  stale: 'stale',
  unreachable: 'stale',
  unknown: 'unknown',
};

/** What the plugin only learns by watching: nothing reported yet is known, not unknown. */
const WATCHED_ONLY: ReadonlySet<Derivation> = new Set<Derivation>([
  'lockAlarm',
  'lockLastChange',
  'batteryLastReplaced',
]);

type Context = {
  health: HealthState;
  /** A bridge says it cannot reach the part: what it still answers for it is from its own memory. */
  partUnreachable?: boolean;
  /** The value itself was just reported or read, so it is fresh. */
  confirmed?: boolean;
  /** When the value's attribute was observed, null when nobody knows; by default the node's last report. */
  observedAt?: string | null;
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

function missingReason({ value: { derive } }: OfferedValue, { unknownReason }: CapabilityValueState): string {
  const reason = unknownReason ?? 'not_reported';
  return reason === 'not_reported' && derive !== undefined && WATCHED_ONLY.has(derive) ? 'nothing_yet' : reason;
}

function reasonOf(
  offered: OfferedValue,
  state: CapabilityValueState,
  freshness: Freshness,
  { health, partUnreachable }: Context,
): string | null {
  if (state.value === null) return missingReason(offered, state);
  if (freshness === 'fresh') return null;
  return partUnreachable || health === 'unreachable' ? 'device_unreachable' : 'stale';
}

export function readingOf(offered: OfferedValue, state: CapabilityValueState, context: Context): DeviceReading {
  const freshness = freshnessOf(offered, state, context);
  const reason = reasonOf(offered, state, freshness, context);
  const observedAt = (context.observedAt === undefined ? state.observedAt : context.observedAt) || null;
  return {
    available: reason === null,
    value: reason === null ? state.value : null,
    unit: state.unit && UNIT_SYMBOL[state.unit],
    observedAt,
    freshness,
    quality: state.quality ?? (reason === null ? 'good' : null),
    reason,
    lastKnown: reason !== null && state.value !== null ? { value: state.value, observedAt } : null,
  };
}
