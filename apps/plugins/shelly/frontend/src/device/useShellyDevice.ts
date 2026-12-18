import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { listDevices } from '../api';

/** The query of the plugin's record of one device, shared by every piece of the host's device page. */
export const shellyDeviceQueryKey = (hardwareId: string) => ['shelly', 'device', hardwareId] as const;

/**
 * The plugin's own record of a device. The host names a Shelly by its hardware ID; the plugin's endpoints take the
 * numeric ID of this record, which the list of devices maps to. The record is one query (the host's query client), so
 * the sections and tabs of a device page show the same record: `reload` in one of them (storing the admin password)
 * updates all of them.
 */
export function useShellyDevice(hardwareId: string) {
  const queryClient = useQueryClient();
  const queryKey = shellyDeviceQueryKey(hardwareId);
  const query = useQuery({
    queryKey,
    queryFn: async () => (await listDevices()).find((candidate) => candidate.hardwareId === hardwareId) ?? null,
    retry: false,
  });

  const reload = useCallback(
    () => queryClient.invalidateQueries({ queryKey: shellyDeviceQueryKey(hardwareId) }),
    [queryClient, hardwareId],
  );

  const { error } = query;
  return {
    device: query.data ?? null,
    loading: query.isPending,
    error: error ? error.message : null,
    reload,
  };
}
