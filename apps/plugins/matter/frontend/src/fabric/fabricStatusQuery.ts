import { queryKeys } from '../queryKeys';
import { getFabricStatus } from './api';

/** How often an open view reads the fabric status again. */
export const FABRIC_POLL_MS = 10_000;

/** A request still running after this long counts as failed, so a stalled one cannot stop the polling. */
export const STALE_REQUEST_MS = 3 * FABRIC_POLL_MS;

/**
 * The fabric status query shared by useFabricStatus and the fabric readiness of readers without commission permission:
 * one key, one request function and one timeout, whichever of them runs the request.
 */
export const fabricStatusQuery = {
  queryKey: queryKeys.fabric(),
  queryFn: (signal?: AbortSignal) => getFabricStatus(signal),
  timeoutMs: STALE_REQUEST_MS,
} as const;
