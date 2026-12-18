import { useEffect } from 'react';
import type { MatterResource } from '../matterResource';
import { queryKeys } from '../queryKeys';
import { useMatterQuery } from '../useMatterQuery';
import { getFabricStatus, type FabricStatus } from './api';

/** How often an open view reads the fabric status again. */
export const FABRIC_POLL_MS = 10_000;

/** A request still running after this long counts as failed, so a stalled one cannot stop the polling. */
export const STALE_REQUEST_MS = 3 * FABRIC_POLL_MS;

/**
 * The fabric status, polled while the browser tab is visible. Used by FabricSection (which passes each status to
 * `onLoaded`) and the Health tab; the fabric readiness of users without commission permission reads the same query.
 */
export function useFabricStatus(
  enabled: boolean,
  onLoaded?: (status: FabricStatus) => void,
): MatterResource<FabricStatus> {
  const resource = useMatterQuery({
    queryKey: queryKeys.fabric(),
    queryFn: (signal) => getFabricStatus(signal),
    enabled,
    live: true,
    pollMs: FABRIC_POLL_MS,
    timeoutMs: STALE_REQUEST_MS,
  });
  const { data } = resource;
  useEffect(() => {
    if (data) onLoaded?.(data);
  }, [data, onLoaded]);
  return resource;
}
