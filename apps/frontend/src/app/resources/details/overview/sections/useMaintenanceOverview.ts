import {
  MaintenanceRequestStatus,
  useFindMaintenances,
  useFindMaintenanceSchedules,
  useListMaintenanceRequests,
} from '@attraccess/react-query-client';
import { useNow } from '../../../../../hooks/useNow';
import { isMaintenanceActive, isMaintenanceUpcoming } from '../../../../../utils/maintenanceState';

/** Open requests, planned maintenance and schedule progress. Shared by the Maintenance summary and body. */
export function useMaintenanceOverview(resourceId: number) {
  const now = useNow(60_000);
  const { data: requests } = useListMaintenanceRequests(
    { path: { resourceId }, query: { status: MaintenanceRequestStatus.OPEN } },
    undefined,
    { refetchInterval: 10_000 },
  );
  const { data: maintenances } = useFindMaintenances(
    { path: { resourceId }, query: { includeActive: true, includeUpcoming: true, includePast: false } },
    undefined,
    { refetchInterval: 10_000 },
  );
  const { data: schedules } = useFindMaintenanceSchedules({ path: { resourceId } }, undefined, {
    refetchInterval: 60_000,
  });
  const list = maintenances?.data ?? [];

  return {
    isLoading: !requests || !maintenances || !schedules,
    requests: requests?.data ?? [],
    isRunning: list.some((maintenance) => isMaintenanceActive(maintenance, now)),
    upcoming: list
      .filter((maintenance) => isMaintenanceUpcoming(maintenance, now))
      .sort((a, b) => +new Date(a.startTime) - +new Date(b.startTime)),
    schedules: (schedules ?? []).filter((schedule) => schedule.enabled && schedule.progress),
    now,
  };
}
