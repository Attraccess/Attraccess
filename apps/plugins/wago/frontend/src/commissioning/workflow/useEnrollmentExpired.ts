import { useEffect, useReducer } from 'react';
import type { CommissioningSession } from '../../api/client';
import { isEnrollmentExpired } from '../model';

/** `isEnrollmentExpired`, re-evaluated when the enrollment runs out while the component is shown. */
export function useEnrollmentExpired(session: CommissioningSession | null): boolean {
  const [, expired] = useReducer((count: number) => count + 1, 0);
  const expiresAt = session?.state === 'awaiting_discovery' ? session.enrollmentExpiresAt : null;
  useEffect(() => {
    const remaining = expiresAt ? Date.parse(expiresAt) - Date.now() : 0;
    if (remaining <= 0) return;
    // A timer can fire a moment early, and nothing would check again.
    const timer = setTimeout(expired, remaining + 50);
    return () => clearTimeout(timer);
  }, [expiresAt]);
  return !!session && isEnrollmentExpired(session);
}
