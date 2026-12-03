import type { FabricBackupStatus } from '../fabric-backup/api';
import type { ReadinessAnswer } from './api';

/**
 * Whether devices can be added, in the order the problems have to be fixed: `unknown` (loading, or the request
 * failed), not connected, recovery required, unreachable (the fabric cannot be asked for), no fabric, ready.
 */
export type FabricReadiness = 'unknown' | ReadinessAnswer;

const ANSWERS: readonly string[] = ['not_connected', 'unreachable', 'recovery_required', 'no_fabric', 'ready'];

/** The readiness endpoint's answer, or `unknown` for anything it should not have said. */
export function readinessOfAnswer(answer: { state?: unknown } | null | undefined): FabricReadiness {
  const state = answer?.state;
  return typeof state === 'string' && ANSWERS.includes(state) ? (state as ReadinessAnswer) : 'unknown';
}

/**
 * The readiness from the fabric status (`matter.devices.read`) and whether the sidecar connection is up (`null` while
 * that is not known yet). "No fabric" needs the backend's `canCreateFabric`: an empty sidecar while Attraccess recorded
 * a fabric is a recovery case, never a fresh start. The UI never decides on its own that a fabric may be created.
 */
export function readinessOfFabric(
  status: FabricBackupStatus | null | undefined,
  connected: boolean | null,
): FabricReadiness {
  if (!status || connected === null) return 'unknown';
  if (!connected) return 'not_connected';
  if (status.recovery.required) return 'recovery_required';
  if (!status.sidecar.reachable) return 'unreachable';
  switch (status.sidecar.state) {
    case 'initialized':
      return 'ready';
    case 'uninitialized':
      return status.actions.canCreateFabric ? 'no_fabric' : 'recovery_required';
    case 'recovery_required':
      return 'recovery_required';
    default:
      return 'unreachable';
  }
}
