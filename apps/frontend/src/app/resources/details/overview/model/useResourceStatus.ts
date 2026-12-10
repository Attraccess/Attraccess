import {
  useFindMaintenances,
  useGetLicenseInformation,
  useGetOneResourceById,
  useResourceUsageGetActiveSession,
  UseResourceUsageGetActiveSessionKeyFn,
} from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../../../hooks/useAuth';
import { useMaintenanceNow } from '../../../../../hooks/useMaintenanceNow';
import { useLiveUpdates } from '../../../../../utils/live-updates';
import { isMaintenanceActive } from '../../../../../utils/maintenanceState';
import { useStartReadiness } from '../../../usage/hooks/useStartReadiness';
import { sessionStartOf } from '../../../usage/sessionDuration';
import { SESSION_EVENTS } from '../../../usage/sessionEvents';

export interface ResourceStatus {
  kind: 'available' | 'inUse' | 'mine' | 'maintenance' | 'blocked';
  /** When the state began, for "since …". */
  since?: string;
  /** The viewer runs a session of their own here, also while maintenance or others' sessions decide the state. */
  hasOwnSession: boolean;
}

/** The machine's state, for the header chip and the action card's accent. */
export function useResourceStatus(resourceId: number): ResourceStatus | undefined {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { data: resource } = useGetOneResourceById({ path: { id: resourceId } });
  const { data: active } = useResourceUsageGetActiveSession({ path: { resourceId } });
  const { data: license } = useGetLicenseInformation();
  // The maintenance API needs its license module; without it, there is no maintenance to show.
  const { data: maintenances } = useFindMaintenances(
    {
      path: { resourceId },
      query: { includeActive: true, includeUpcoming: true, includePast: false },
    },
    undefined,
    { refetchInterval: 10_000, enabled: !!license?.modules.includes('maintenance') },
  );
  const now = useMaintenanceNow(maintenances?.data);
  const readiness = useStartReadiness(resourceId);

  // The header shows on every tab, also those without the session card that follows these events.
  useLiveUpdates({
    topic: 'resource',
    resourceId,
    onUpdate: (event: { eventType?: string }) => {
      if (!SESSION_EVENTS.has(event.eventType ?? '')) return;
      void queryClient.invalidateQueries({ queryKey: UseResourceUsageGetActiveSessionKeyFn({ path: { resourceId } }) });
    },
  });

  if (!active) return undefined;

  const sessions = active.usages ?? (active.usage ? [active.usage] : []);
  const mine = sessions.find((usage) => !!user && usage.userId === user.id);
  const hasOwnSession = !!mine;

  const maintenance = (maintenances?.data ?? []).find((entry) => isMaintenanceActive(entry, now));
  if (maintenance) return { kind: 'maintenance', since: String(maintenance.startTime), hasOwnSession };

  if (mine) return { kind: 'mine', since: sessionStartOf(mine), hasOwnSession };

  const limit = active.maxParallelSessions ?? resource?.maxParallelSessions ?? 1;
  if ((active.activeSessionCount ?? sessions.length) >= limit && sessions.length > 0) {
    return { kind: 'inUse', since: sessionStartOf(sessions[0]), hasOwnSession };
  }
  return { kind: readiness?.ready === false ? 'blocked' : 'available', hasOwnSession };
}
