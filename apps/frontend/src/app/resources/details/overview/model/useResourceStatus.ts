import {
  type ResourceUsageGetActiveSessionResponse,
  useFindMaintenances,
  useGetOneResourceById,
  useResourceUsageGetActiveSession,
  UseResourceUsageGetActiveSessionKeyFn,
  useResourceUsageStartReadiness,
} from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useModuleLicense } from '../../../../../components/licenseRefusal/useModuleLicense';
import { useAuth } from '../../../../../hooks/useAuth';
import { useMaintenanceNow } from '../../../../../hooks/useMaintenanceNow';
import { useLiveUpdates } from '../../../../../utils/live-updates';
import { isMaintenanceActive } from '../../../../../utils/maintenanceState';
import { sessionStartOf } from '../../../usage/sessionDuration';
import { SESSION_EVENTS } from '../../../usage/sessionEvents';

export interface ResourceStatus {
  kind: 'available' | 'inUse' | 'mine' | 'maintenance' | 'blocked';
  /** When the state began, for "since …". */
  since?: string;
  /** The viewer runs a session of their own here, also while maintenance or others' sessions decide the state. */
  hasOwnSession: boolean;
}

/**
 * The machine's state, for the header chip and the action card's accent. Undefined until every answer that decides it
 * is in (active sessions, start readiness and, with the maintenance module, maintenances): a provisional "Available"
 * that turns into "Cannot start" or "Under maintenance" a moment later would look like a real change and animate.
 */
export function useResourceStatus(resourceId: number): ResourceStatus | undefined {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { data: resource } = useGetOneResourceById({ path: { id: resourceId } });
  const { data: active } = useResourceUsageGetActiveSession({ path: { resourceId } });
  const { status: licenseStatus } = useModuleLicense('maintenance');
  const isLicensePending = licenseStatus === 'loading';
  // The maintenance API needs its license module; without it, there is no maintenance to show.
  const hasMaintenanceModule = licenseStatus === 'licensed';
  const { data: maintenances, isPending: isMaintenancePending } = useFindMaintenances(
    {
      path: { resourceId },
      query: { includeActive: true, includeUpcoming: true, includePast: false },
    },
    undefined,
    { refetchInterval: 10_000, enabled: hasMaintenanceModule },
  );
  const now = useMaintenanceNow(maintenances?.data);
  // The same query and options as useStartReadiness, read directly for its pending state.
  const { data: readiness, isPending: isReadinessPending } = useResourceUsageStartReadiness(
    { path: { resourceId } },
    undefined,
    // Meter and flow changes raise no event for every cause, so the answer is asked again now and then.
    { refetchInterval: 15_000 },
  );
  // Once known, a status stays while a source loads again (ending a session here resets the active-session query): a
  // gap would blank the chip and hide the change from the action card's motion.
  const [last, setLast] = useState<{ resourceId: number; status: ResourceStatus }>();

  // The header shows on every tab, also those without the session card that follows these events.
  useLiveUpdates({
    topic: 'resource',
    resourceId,
    onUpdate: (event: { eventType?: string }) => {
      if (!SESSION_EVENTS.has(event.eventType ?? '')) return;
      void queryClient.invalidateQueries({ queryKey: UseResourceUsageGetActiveSessionKeyFn({ path: { resourceId } }) });
    },
  });

  // A failed read counts as answered (no maintenance, ready), as before; a disabled query stays pending, so it only
  // counts while it is enabled.
  const isMaintenanceLoading = isLicensePending || (hasMaintenanceModule && isMaintenancePending);
  const status =
    !active || isReadinessPending || isMaintenanceLoading
      ? undefined
      : deriveStatus({
          active,
          userId: user?.id,
          maintenance: (maintenances?.data ?? []).find((entry) => isMaintenanceActive(entry, now)),
          maxParallelSessions: resource?.maxParallelSessions,
          ready: readiness?.ready,
        });
  if (status && (last?.resourceId !== resourceId || !sameStatus(last.status, status))) setLast({ resourceId, status });
  return status ?? (last?.resourceId === resourceId ? last.status : undefined);
}

const sameStatus = (a: ResourceStatus, b: ResourceStatus) =>
  a.kind === b.kind && a.since === b.since && a.hasOwnSession === b.hasOwnSession;

function deriveStatus({
  active,
  userId,
  maintenance,
  maxParallelSessions,
  ready,
}: {
  active: ResourceUsageGetActiveSessionResponse;
  userId: number | undefined;
  maintenance: { startTime: unknown } | undefined;
  maxParallelSessions: number | undefined;
  ready: boolean | undefined;
}): ResourceStatus {
  const sessions = active.usages ?? (active.usage ? [active.usage] : []);
  const mine = sessions.find((usage) => userId !== undefined && usage.userId === userId);
  const hasOwnSession = !!mine;

  if (maintenance) return { kind: 'maintenance', since: String(maintenance.startTime), hasOwnSession };

  if (mine) return { kind: 'mine', since: sessionStartOf(mine), hasOwnSession };

  const limit = active.maxParallelSessions ?? maxParallelSessions ?? 1;
  if ((active.activeSessionCount ?? sessions.length) >= limit && sessions.length > 0) {
    return { kind: 'inUse', since: sessionStartOf(sessions[0]), hasOwnSession };
  }
  return { kind: ready === false ? 'blocked' : 'available', hasOwnSession };
}
