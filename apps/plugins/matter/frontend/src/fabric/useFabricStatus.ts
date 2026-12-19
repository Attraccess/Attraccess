import { useEffect } from 'react';
import type { MatterResource } from '../matterResource';
import { useMatterQuery } from '../useMatterQuery';
import type { FabricStatus } from './api';
import { FABRIC_POLL_MS, fabricStatusQuery } from './fabricStatusQuery';

export { FABRIC_POLL_MS };

/**
 * The fabric status, polled while the browser tab is visible. Used by FabricSection (which passes each status to
 * `onLoaded`) and the Health tab; the fabric readiness of users without commission permission reads the same query.
 */
export function useFabricStatus(
  enabled: boolean,
  onLoaded?: (status: FabricStatus) => void,
): MatterResource<FabricStatus> {
  const resource = useMatterQuery({
    ...fabricStatusQuery,
    enabled,
    live: true,
    pollMs: FABRIC_POLL_MS,
  });
  const { data } = resource;
  useEffect(() => {
    if (data) onLoaded?.(data);
  }, [data, onLoaded]);
  return resource;
}
