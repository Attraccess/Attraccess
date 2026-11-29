import { useEffect, useReducer } from 'react';
import type { CommissioningSession } from '../../api/client';
import { canRestartEnrollment } from '../model';

/** `canRestartEnrollment`, re-evaluated when the enrollment runs out while the dialog is open. */
export function useCanRestartEnrollment(session: CommissioningSession | null): boolean {
  const [, expired] = useReducer((count: number) => count + 1, 0);
  const expiresAt = session?.state === 'awaiting_discovery' ? session.enrollmentExpiresAt : null;
  useEffect(() => {
    const remaining = expiresAt ? Date.parse(expiresAt) - Date.now() : 0;
    if (remaining <= 0) return;
    const timer = setTimeout(expired, remaining);
    return () => clearTimeout(timer);
  }, [expiresAt]);
  return !!session && canRestartEnrollment(session);
}
