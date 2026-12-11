import { createPluginApiClient, PluginApiError } from '@attraccess/plugins-frontend-sdk';
import { useQuery } from '@tanstack/react-query';
import type { ShellyResourceDevices } from '../../../resource-devices-types';

const api = createPluginApiClient('/api/shelly');
/** The server caches each device's probe for as long, so polling faster would not show anything newer. */
export const POLL_MS = 30_000;

/** Whether any flow of the resource names a Shelly, in the registry or not. */
export const usesShelly = (data: ShellyResourceDevices) => data.devices.length > 0 || data.missing.length > 0;

/** The server refused the viewer (signed out, or a role taken away): the tile is hidden, not shown as stale. */
export const isAccessDenied = (error: unknown) =>
  error instanceof PluginApiError && (error.status === 401 || error.status === 403);

/**
 * One query for the tile's summary and body. A resource whose flows use a Shelly is polled; so is one whose first
 * lookup failed, so one transient failure does not hide an offline device until a reload.
 */
export function useResourceDevicesQuery(resourceId: number, enabled = true) {
  return useQuery({
    queryKey: ['shelly', 'resource-devices', resourceId],
    queryFn: ({ signal }) => api.request<ShellyResourceDevices>(`/resources/${resourceId}/devices`, { signal }),
    enabled,
    staleTime: POLL_MS,
    refetchInterval: ({ state }) => {
      if (isAccessDenied(state.error)) return false;
      return (state.data ? usesShelly(state.data) : state.status === 'error') ? POLL_MS : false;
    },
    retry: false,
  });
}
