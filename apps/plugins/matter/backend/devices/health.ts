import type { IcdFacts, NodeHealth } from '@attraccess/matter-contract';
import type { HealthState, LifecycleState } from './entities';

/** Silence allowed before anything is known about a node's reporting: the sidecar's battery-device ceiling. */
export const DEFAULT_SILENCE_WINDOW_MS = 10 * 60_000;
/** The smallest grace on top of the expected silence: network jitter and the sidecar's keep-alive throttling. */
export const MIN_GRACE_MS = 30_000;

/** What the plugin knows about a node's reachability right now. */
export type HealthFacts = {
  lifecycleState: LifecycleState;
  /** The plugin's connection to the sidecar is up; without it nothing about the node is known. */
  sidecarConnected: boolean;
  /** The last `subscription.report` the sidecar sent for the node, if any since it connected. */
  report: Pick<NodeHealth, 'connectionState' | 'subscriptionActive' | 'maxIntervalSec' | 'intermittent' | 'icd'> | null;
  /** The last sign of life (ISO): a report, a keep-alive or a check-in. */
  lastContactAt: string | null;
  /** A device fault that is still active (an alarm that has not cleared). */
  faultCode: string | null;
  /** Why the sidecar last reported on the node (`reconnecting`, `check_in_missed`, …). */
  reason?: NodeHealth['reason'] | null;
};

/** Signals that the node is gone, not merely between reports: they make it unreachable inside the window too. */
const EXPLICIT_LOSS: ReadonlySet<NodeHealth['reason']> = new Set(['check_in_missed', 'peer_left']);

/**
 * How long a node may stay silent before that silence means something. It follows from what the node negotiated and
 * reported: the subscription's max interval, its ICD idle duration and check-in back-off, and its session idle
 * interval. A battery constant is used only while none of these is known, as the default.
 */
export function silenceWindowMs(report: HealthFacts['report']): number {
  const icd: IcdFacts | null = report?.icd ?? null;
  const base = Math.max(
    (report?.maxIntervalSec ?? 0) * 1000,
    (icd?.idleModeDurationSec ?? 0) * 1000,
    (icd?.maximumCheckInBackoffSec ?? 0) * 1000,
    icd?.sessionIdleIntervalMs ?? 0,
  );
  if (base === 0) return DEFAULT_SILENCE_WINDOW_MS;
  return base + Math.max(MIN_GRACE_MS, Math.floor(base / 2));
}

/**
 * The health of a node, from the facts alone (pure, so the boundaries are testable with a fixed clock). Sleeping is a
 * device that may sleep, inside its expected silence: it is not offline. Stale is a connected device that should have
 * reported by now. Unreachable is one the sidecar lost beyond the window, or one that explicitly left or missed its
 * check-in. Inside the window a (re)subscription in progress (a new node, a resubscribe after a restart, a reconnect)
 * is not a loss: the node stays reachable, its reason says what the sidecar is doing, and nothing is audited.
 */
export function deriveHealth(facts: HealthFacts, now: number): HealthState {
  if (facts.lifecycleState === 'detached') return 'detached';
  if (!facts.sidecarConnected || facts.report === null) return 'unknown';
  if (facts.faultCode) return 'faulted';
  const { report } = facts;
  const lastContact = facts.lastContactAt === null ? Number.NaN : Date.parse(facts.lastContactAt);
  const withinWindow = Number.isFinite(lastContact) && now - lastContact <= silenceWindowMs(report);
  if (report.connectionState === 'connected') return withinWindow ? 'reachable' : 'stale';
  if (!withinWindow) return 'unreachable';
  // A missed check-in or a node that left is a loss even for a device that may sleep: check before sleeping.
  if (facts.reason && EXPLICIT_LOSS.has(facts.reason)) return 'unreachable';
  if (report.intermittent) return 'sleeping';
  return 'reachable';
}

/** Health states that mean the node was not usable. Leaving one for `reachable` is a recovery. */
const TROUBLED: ReadonlySet<HealthState> = new Set(['unreachable', 'stale', 'faulted']);

export type HealthTransition = 'unreachable' | 'faulted' | 'recovered';

/**
 * The operational edge a change of health is, if any. Only these three are audited; `sleeping`, `stale` and `unknown`
 * are expected states (sleep, a short reconnect, the plugin itself being disconnected) and are never audited.
 * `previous` is the last state known before (never `unknown`): a node that was unreachable before the plugin lost the
 * sidecar and is reachable after it reconnected has recovered, and one faulted before and after has not changed.
 */
export function healthTransition(previous: HealthState | null, next: HealthState): HealthTransition | null {
  if (next === 'unknown' || previous === next) return null;
  if (next === 'unreachable') return 'unreachable';
  if (next === 'faulted') return 'faulted';
  if (next === 'reachable' && previous !== null && TROUBLED.has(previous)) return 'recovered';
  return null;
}
