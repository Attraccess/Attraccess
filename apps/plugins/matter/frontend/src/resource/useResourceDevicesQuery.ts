import { PluginApiError } from '@attraccess/plugins-frontend-sdk';
import { useQuery } from '@tanstack/react-query';
import type { MatterResourceDevices } from '../../../shared/resource-devices';
import { matterApiClient } from '../matterApi';

export const POLL_MS = 10_000;

/** Whether any flow of the resource names a Matter device, in the fabric or not. */
export const usesMatter = (data: MatterResourceDevices) => data.devices.length > 0 || data.missing.length > 0;

/** The server refused the viewer (signed out, or a role taken away): the tile is hidden, not shown as stale. */
export const isAccessDenied = (error: unknown) =>
  error instanceof PluginApiError && (error.status === 401 || error.status === 403);

/**
 * One query for the tile's summary and body. A resource whose flows use a Matter device is polled; so is one whose
 * first lookup failed, so one transient failure does not hide an unreachable device until a reload.
 */
export function useResourceDevicesQuery(resourceId: number, enabled = true) {
  return useQuery({
    queryKey: ['matter', 'resource-devices', resourceId],
    queryFn: ({ signal }) =>
      matterApiClient.request<MatterResourceDevices>(`/resources/${resourceId}/devices`, { signal }),
    enabled,
    staleTime: POLL_MS,
    refetchInterval: ({ state }) => {
      if (isAccessDenied(state.error)) return false;
      return (state.data ? usesMatter(state.data) : state.status === 'error') ? POLL_MS : false;
    },
    retry: false,
  });
}
