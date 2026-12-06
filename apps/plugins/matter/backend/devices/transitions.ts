import type { HealthState } from '../../shared/devices';

/** Health states that mean the node was not usable. Leaving one for `reachable` is a recovery. */
const TROUBLED: ReadonlySet<HealthState> = new Set(['unreachable', 'stale', 'faulted']);

export type HealthTransition = 'unreachable' | 'faulted' | 'recovered';

/**
 * The operational edge a change of health is, if any. Only these three are audited; `sleeping`, `stale` and `unknown`
 * are expected states (sleep, a short reconnect, Matter paused) and are never audited. `previous` is the last state
 * known before (never `unknown`): a node that was unreachable before Matter paused and is reachable after it resumed
 * has recovered, and one faulted before and after has not changed.
 */
export function healthTransition(previous: HealthState | null, next: HealthState): HealthTransition | null {
  if (next === 'unknown' || previous === next) return null;
  if (next === 'unreachable') return 'unreachable';
  if (next === 'faulted') return 'faulted';
  if (next === 'reachable' && previous !== null && TROUBLED.has(previous)) return 'recovered';
  return null;
}
