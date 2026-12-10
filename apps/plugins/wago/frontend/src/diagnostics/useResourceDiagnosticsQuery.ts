import { createPluginApiClient } from '@attraccess/plugins-frontend-sdk';
import { useQuery } from '@tanstack/react-query';
import type { WagoResourceDiagnostics } from '../../../diagnostics-types';
import { usesWago } from './resourceDiagnosticsModel';

const api = createPluginApiClient('/api/wago');
const POLL_MS = 30_000;

/**
 * One query for the resource section's summary and body. Resources known to use WAGO are polled; so is a resource
 * whose first lookup failed, so one transient failure does not hide an unreachable controller until a reload.
 */
export function useResourceDiagnosticsQuery(resourceId: number, enabled = true) {
  return useQuery({
    queryKey: ['wago', 'resource-diagnostics', resourceId],
    queryFn: ({ signal }) => api.request<WagoResourceDiagnostics>(`/resources/${resourceId}/diagnostics`, { signal }),
    enabled,
    staleTime: POLL_MS,
    refetchInterval: ({ state }) => ((state.data ? usesWago(state.data) : state.status === 'error') ? POLL_MS : false),
    retry: false,
  });
}
