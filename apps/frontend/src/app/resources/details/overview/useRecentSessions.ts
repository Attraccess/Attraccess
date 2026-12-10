import { useResourceUsageGetHistory } from '@attraccess/react-query-client';
import { useAuth } from '../../../../hooks/useAuth';

/** The viewer's last sessions on a resource. Shared by RecentSessionsCard and the You section, so both read one query. */
export function useRecentSessions(resourceId: number) {
  const { user } = useAuth();
  return useResourceUsageGetHistory(
    { path: { resourceId }, query: { page: 1, limit: 3, userId: user?.id } },
    undefined,
    { enabled: !!user?.id },
  );
}
