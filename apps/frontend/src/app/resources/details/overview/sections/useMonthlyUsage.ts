import { useResourceUsageGetHistory } from '@attraccess/react-query-client';
import { useMemo } from 'react';
import { useNow } from '../../../../../hooks/useNow';
import { useOperatingDuration } from '../../../operatingDuration';

/** Sessions and hours in use since the first of the month. Shared by the Usage summary and body. */
export function useMonthlyUsage(resourceId: number): { sessions?: number; durationMs?: number; isError: boolean } {
  // A range that moved with every render would be a new query each time.
  const now = useNow(60 * 60_000);
  const range = useMemo(() => {
    const end = new Date(now);
    end.setMinutes(0, 0, 0);
    end.setHours(end.getHours() + 1);
    // From `now`, not `end`: in a month's last hour `end` is already in the next month.
    return { start: new Date(now.getFullYear(), now.getMonth(), 1), end };
  }, [now]);
  const { data: history, isError } = useResourceUsageGetHistory({
    path: { resourceId },
    query: { page: 1, limit: 1, startedAfter: range.start.toISOString() },
  });
  const { data: duration } = useOperatingDuration(resourceId, true, range);
  return { sessions: history?.total, durationMs: duration?.sessionDurationMs, isError };
}
