import type { Availability, Reservation } from './types';

/** The next thing that takes the machine: a pending or confirmed booking, or maintenance. */
export interface UpcomingEntry {
  key: string;
  kind: 'booking' | 'maintenance';
  start: number;
  /** null: maintenance without a known end. */
  end: number | null;
  reservation?: Reservation;
}

/** The first `count` entries that have not ended at `now` (a running one counts), by start. */
export function upcomingOf(availability: Availability, now: number, count: number): UpcomingEntry[] {
  const bookings = availability.reservations
    .filter(({ status }) => status === 'pending' || status === 'confirmed')
    .map<UpcomingEntry>((reservation) => ({
      key: `r${reservation.id}`,
      kind: 'booking',
      start: new Date(reservation.startTime).getTime(),
      end: new Date(reservation.endTime).getTime(),
      reservation,
    }));
  const maintenance = availability.maintenance.map<UpcomingEntry>((window, index) => ({
    key: `m${index}`,
    kind: 'maintenance',
    start: new Date(window.startTime).getTime(),
    end: window.endTime === null ? null : new Date(window.endTime).getTime(),
  }));
  return [...bookings, ...maintenance]
    .filter((entry) => entry.end === null || entry.end > now)
    .sort((a, b) => a.start - b.start)
    .slice(0, count);
}
