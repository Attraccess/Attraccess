import { DeviceHealthState, useResourceDevicesGetAll } from '@attraccess/react-query-client';
import { useMemo } from 'react';

const REFETCH_MS = 15_000;

/** The devices the flows of a resource use, kept current while there are any. */
export function useResourceDevices(resourceId: number) {
  const { data, isLoading, isError } = useResourceDevicesGetAll({ path: { resourceId } }, undefined, {
    refetchInterval: (query) => (query.state.data?.devices.length ? REFETCH_MS : false),
  });
  const devices = useMemo(() => {
    const known = data?.devices ?? [];
    // After a failed request nobody knows any more whether they are reachable.
    return isError
      ? known.map((device) => ({ ...device, health: { state: DeviceHealthState.UNKNOWN, reason: null, since: null } }))
      : known;
  }, [data, isError]);
  return { devices, isLoading, isError };
}
