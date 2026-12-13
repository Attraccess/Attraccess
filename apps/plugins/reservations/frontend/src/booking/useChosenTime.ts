import { chosenStart, spanFrom, type WantedTime } from '../lib/bookingTime';
import { useBookingDay } from '../lib/queries';
import type { BookingDay, TimeSpan } from '../lib/types';

interface Input {
  resourceId: number;
  /** The booking that changes; left out for a new one. */
  reservationId?: number;
  durationMinutes: number;
  /** Null while no day is shown. */
  wanted: WantedTime | null;
}

export interface ChosenTime {
  /** The day on screen; while another one loads, the one before it. */
  day: BookingDay | undefined;
  /** The time that would be booked; null until it is known or when the day has no room. */
  span: TimeSpan | null;
  isLoading: boolean;
  error: unknown;
  retry: () => void;
}

/** The day the booking dialogs show and the free time selected on it. Shared by `BookingForm` and `ChangeBookingForm`. */
export function useChosenTime({ resourceId, reservationId, durationMinutes, wanted }: Input): ChosenTime {
  const query = useBookingDay(
    wanted && { resourceId, reservationId, durationMinutes, date: wanted.date, near: wanted.near },
  );
  const day = wanted ? query.data : undefined;
  // Another start on the same day asks the server again, but the day on screen already answers it.
  const isLoading =
    wanted !== null &&
    (query.isPending ||
      (query.isPlaceholderData && (day?.date !== wanted.date || day.durationMinutes !== durationMinutes)));
  const start = wanted && !isLoading && !query.isError ? chosenStart(day, wanted) : null;
  return {
    day,
    span: start && day ? spanFrom(start, day.durationMinutes) : null,
    isLoading,
    error: query.isError ? query.error : undefined,
    retry: () => void query.refetch(),
  };
}
