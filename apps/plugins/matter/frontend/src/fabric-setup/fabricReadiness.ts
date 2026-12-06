import { READINESS_STATES, STORAGE_STATES } from '../../../shared/fabric';
import type { FabricStatus, StorageState } from '../fabric/api';
import type { ReadinessAnswer } from './api';

/**
 * Whether devices can be added, in the order the problems have to be fixed: `unknown` (loading, or the request
 * failed), not connected, unreachable (the fabric cannot be asked for, e.g. no storage), no fabric, ready.
 */
export type FabricReadiness = 'unknown' | ReadinessAnswer;

const ANSWERS: readonly string[] = READINESS_STATES;
const STORAGE: readonly string[] = STORAGE_STATES;

/** The readiness endpoint's answer, or `unknown` for anything it should not have said. */
export function readinessOfAnswer(answer: { state?: unknown } | null | undefined): FabricReadiness {
  const state = answer?.state;
  return typeof state === 'string' && ANSWERS.includes(state) ? (state as ReadinessAnswer) : 'unknown';
}

/** The storage state the readiness endpoint reported, or null when it said none it should have. */
export function storageOfAnswer(answer: { storage?: unknown } | null | undefined): StorageState | null {
  const storage = answer?.storage;
  return typeof storage === 'string' && STORAGE.includes(storage) ? (storage as StorageState) : null;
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
