import type { CommissioningSession } from '../../api/client';
import { canRestartEnrollment } from '../model';
import { useEnrollmentExpired } from './useEnrollmentExpired';

/** `canRestartEnrollment`, re-evaluated when the enrollment runs out while the dialog is open. */
export function useCanRestartEnrollment(session: CommissioningSession | null): boolean {
  const expired = useEnrollmentExpired(session);
  return expired && !!session && canRestartEnrollment(session);
}
