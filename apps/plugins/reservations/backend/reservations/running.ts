import type { ReservationRow } from '../storage/reservation-table';

/** A confirmed booking that started, or whose holder checked in early: only its end can still change. */
export function isRunning(booking: Pick<ReservationRow, 'status' | 'startTime' | 'checkedInAt'>, now: Date): boolean {
  return booking.status === 'confirmed' && (booking.startTime.getTime() <= now.getTime() || !!booking.checkedInAt);
}
