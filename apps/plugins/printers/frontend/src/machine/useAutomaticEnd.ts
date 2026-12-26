import { useQuery } from '@tanstack/react-query';
import { fetchActiveSession } from '../api';

/** When the person's running session ends by itself, or null when it does not. */
export function useAutomaticEnd(resourceId: number, hasSession: boolean): Date | null {
  const session = useQuery({
    queryKey: ['printers', 'session', resourceId],
    queryFn: () => fetchActiveSession(resourceId),
    enabled: hasSession,
  });
  const end = hasSession ? session.data?.usage?.autoEndAt : null;
  return end ? new Date(end) : null;
}
