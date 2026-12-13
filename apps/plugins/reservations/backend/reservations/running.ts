import type { ReservationRow } from '../storage/reservation-table';

/** A confirmed booking that started, or whose holder checked in early: only its end can still change. */
export function isRunning(booking: Pick<ReservationRow, 'status' | 'startTime' | 'checkedInAt'>, now: Date): boolean {
  return booking.status === 'confirmed' && (booking.startTime.getTime() <= now.getTime() || !!booking.checkedInAt);
}

/** Until when the holder has to check in: the grace period after the start, but never after the end. */
export const checkInDeadline = (
  { startTime, endTime }: Pick<ReservationRow, 'startTime' | 'endTime'>,
  graceMinutes: number,
): Date => new Date(Math.min(startTime.getTime() + graceMinutes * 60_000, endTime.getTime()));
