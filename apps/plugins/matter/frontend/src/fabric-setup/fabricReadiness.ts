import type { FabricStatus } from '../fabric/api';
import type { ReadinessAnswer } from './api';

/**
 * Whether devices can be added, in the order the problems have to be fixed: `unknown` (loading, or the request
 * failed), not connected, unreachable (the fabric cannot be asked for, e.g. no storage), no fabric, ready.
 */
export type FabricReadiness = 'unknown' | ReadinessAnswer;

const ANSWERS: readonly string[] = ['not_connected', 'unreachable', 'no_fabric', 'ready'];

/** The readiness endpoint's answer, or `unknown` for anything it should not have said. */
export function readinessOfAnswer(answer: { state?: unknown } | null | undefined): FabricReadiness {
  const state = answer?.state;
  return typeof state === 'string' && ANSWERS.includes(state) ? (state as ReadinessAnswer) : 'unknown';
}

/** The readiness from the fabric status (`matter.devices.read`). */
export function readinessOfFabric(status: FabricStatus | null | undefined): FabricReadiness {
  if (!status) return 'unknown';
  if (!status.connected) return 'not_connected';
  switch (status.fabric.state) {
    case 'initialized':
      return 'ready';
    case 'uninitialized':
      return 'no_fabric';
    default:
      return 'unreachable';
  }
}
