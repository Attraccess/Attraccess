import { useCallback, useEffect } from 'react';
import { useMatterResource, type MatterResource } from '../useMatterResource';
import { useVisiblePoll } from '../useVisiblePoll';
import { getFabricStatus, type FabricStatus } from './api';

/** How often an open view reads the fabric status again. */
export const FABRIC_POLL_MS = 10_000;

/**
 * The fabric status, polled while the browser tab is visible. Used by FabricSection (which passes each status to
 * `onLoaded`) and the Health tab.
 */
export function useFabricStatus(
  enabled: boolean,
  onLoaded?: (status: FabricStatus) => void,
): MatterResource<FabricStatus> {
  const load = useCallback(() => getFabricStatus(), []);
  const resource = useMatterResource(load, enabled, { live: true });
  const { data, refetch } = resource;
  useEffect(() => {
    if (data) onLoaded?.(data);
  }, [data, onLoaded]);
  useVisiblePoll(refetch, FABRIC_POLL_MS, enabled);
  return resource;
}
