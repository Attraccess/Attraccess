import { ReservationError } from '../reservations/errors';

/** Conflicts about the time itself, where another time helps. */
const TAKEN_CODES: readonly string[] = ['OVERLAP', 'OWN_OVERLAP', 'MAINTENANCE'];

export const isTaken = (error: unknown): error is ReservationError =>
  error instanceof ReservationError && TAKEN_CODES.includes(error.code);

/**
 * Runs a booking or a change. When the time is taken, the error answer also carries the nearest free time of the same
 * length (`nearestFree`, or null when there is none), so the caller can offer it at once.
 */
export async function withNearestFree<T>(
  work: () => Promise<T>,
  find: () => Promise<{ startTime: Date; durationMinutes: number } | null>,
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!isTaken(error)) throw error;
    const nearest = await find().catch(() => null);
    throw new ReservationError(error.code, error.message, {
      nearestFree: nearest && {
        startTime: nearest.startTime.toISOString(),
        endTime: new Date(nearest.startTime.getTime() + nearest.durationMinutes * 60_000).toISOString(),
      },
    });
  }
}
