import type { WagoEnrollmentRow } from '../storage';

export type WagoEnrollment = WagoEnrollmentRow;

/** Neither used, revoked nor expired: its credential still admits a claim. */
export function isActiveEnrollment(enrollment: WagoEnrollment): boolean {
  return !enrollment.consumedAt && !enrollment.revokedAt && Date.parse(enrollment.expiresAt) > Date.now();
}
