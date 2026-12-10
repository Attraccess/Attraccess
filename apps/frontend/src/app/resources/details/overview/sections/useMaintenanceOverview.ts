import {
  MaintenanceRequestStatus,
  useFindMaintenances,
  useFindMaintenanceSchedules,
  useListMaintenanceRequests,
} from '@attraccess/react-query-client';
import { useMaintenanceNow } from '../../../../../hooks/useMaintenanceNow';
import { isMaintenanceActive, isMaintenanceUpcoming } from '../../../../../utils/maintenanceState';

/** Open requests, planned maintenance and schedule progress. Shared by the Maintenance summary and body. */
export function useMaintenanceOverview(resourceId: number) {
  const { data: requests, isPending: requestsPending } = useListMaintenanceRequests(
    { path: { resourceId }, query: { status: MaintenanceRequestStatus.OPEN } },
    undefined,
    { refetchInterval: 10_000 },
  );
  const { data: maintenances, isPending: maintenancesPending } = useFindMaintenances(
    { path: { resourceId }, query: { includeActive: true, includeUpcoming: true, includePast: false } },
    undefined,
    { refetchInterval: 10_000 },
  );
  const { data: schedules, isPending: schedulesPending } = useFindMaintenanceSchedules(
    { path: { resourceId } },
    undefined,
    {
      refetchInterval: 60_000,
    },
  );
  const list = maintenances?.data ?? [];
  // Moves when a planned maintenance starts, so it flips from upcoming to running at that moment.
  const now = useMaintenanceNow(maintenances?.data);

  return {
    // A failed query is not loading: the section shows what it has instead of a skeleton that never ends.
    isLoading: requestsPending || maintenancesPending || schedulesPending,
    requests: requests?.data ?? [],
    isRunning: list.some((maintenance) => isMaintenanceActive(maintenance, now)),
    upcoming: list
      .filter((maintenance) => isMaintenanceUpcoming(maintenance, now))
      .sort((a, b) => +new Date(a.startTime) - +new Date(b.startTime)),
    schedules: (schedules ?? []).filter((schedule) => schedule.enabled && schedule.progress),
    now,
  };
}
