import type { DeviceHealthState, IcdFacts, NodeHealth } from '@attraccess/matter-contract';

/** Silence allowed before anything is known about a node's reporting: a battery device's ceiling. */
export const DEFAULT_SILENCE_WINDOW_MS = 10 * 60_000;
/** The smallest grace on top of the expected silence: network jitter and keep-alive throttling. */
export const MIN_GRACE_MS = 30_000;

export type SilenceFacts = {
  maxIntervalSec: number | null;
  icd: IcdFacts | null;
};

export type HealthDerivationFacts = SilenceFacts & {
  connectionState: NodeHealth['connectionState'];
  intermittent: boolean;
  /** The last sign of life: a report, a keep-alive or a check-in. */
  lastAliveAt: Date | null;
  /** Since when the sidecar watches the node: silence before this says nothing about the device. */
  observedSince: Date;
  /** A device fault that is still active. */
  fault: string | null;
  reason: NodeHealth['reason'];
};

/** Signals that the node is gone, not merely between reports: they make it unreachable inside the window too. */
const EXPLICIT_LOSS: ReadonlySet<NodeHealth['reason']> = new Set(['check_in_missed', 'peer_left']);

/**
 * How long a node may stay silent before that silence means something. It follows from what the node negotiated and
 * reported: the subscription's max interval, its ICD idle duration and check-in back-off, and its session idle
 * interval. A battery constant is used only while none of these is known.
 */
export function silenceWindowMs({ maxIntervalSec, icd }: SilenceFacts): number {
  const base = Math.max(
    (maxIntervalSec ?? 0) * 1000,
    (icd?.idleModeDurationSec ?? 0) * 1000,
    (icd?.maximumCheckInBackoffSec ?? 0) * 1000,
    icd?.sessionIdleIntervalMs ?? 0,
  );
  if (base === 0) return DEFAULT_SILENCE_WINDOW_MS;
  return base + Math.max(MIN_GRACE_MS, Math.floor(base / 2));
}

/**
 * The health of a node, from the facts alone. Sleeping is a device that may sleep, inside its expected silence: it is
 * not offline. Stale is a connected device that should have reported by now. Unreachable is one the sidecar lost beyond
 * the window, or one that explicitly left or missed its check-in. Inside the window a (re)subscription in progress is
 * not a loss. A node never heard from is unknown until the window since the sidecar started watching has passed.
 */
export function deriveHealth(facts: HealthDerivationFacts, now: number): DeviceHealthState {
  if (facts.fault) return 'faulted';
  const connected = facts.connectionState === 'connected';
  const silentSince = (facts.lastAliveAt ?? facts.observedSince).getTime();
  const withinWindow = now - silentSince <= silenceWindowMs(facts);
  if (facts.lastAliveAt === null) {
    if (EXPLICIT_LOSS.has(facts.reason)) return 'unreachable';
    if (withinWindow) return 'unknown';
  }
  if (connected) return withinWindow ? 'reachable' : 'stale';
  // A missed check-in or a node that left is a loss even for a device that may sleep: check before sleeping.
  if (!withinWindow || EXPLICIT_LOSS.has(facts.reason)) return 'unreachable';
  return facts.intermittent ? 'sleeping' : 'reachable';
}
