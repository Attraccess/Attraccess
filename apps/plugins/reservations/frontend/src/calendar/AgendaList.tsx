import { EmptyState } from '@attraccess/plugins-frontend-ui';
import { useReservationsTranslations } from '../i18n';
import type { Reservation } from '../lib/types';
import { BookingChip } from './BookingChip';
import { bookingsOnDay } from './calendarPeriod';
import { useFormatters } from '../lib/useFormatters';

interface Props {
  items: readonly Reservation[];
  days: readonly string[];
  today: string;
  timezone: string | null;
  showUser: boolean;
}

/** The day and week views on a phone: the days with bookings, each booking on its own line. */
export function AgendaList({ items, days, today, timezone, showUser }: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  const format = useFormatters(timezone);
  const withBookings = days
    .map((day) => ({ day, bookings: bookingsOnDay(items, day, format.zone) }))
    .filter((entry) => entry.bookings.length > 0);
  if (withBookings.length === 0) return <EmptyState message={t('calendar.emptyPeriod')} />;
  return (
    <div className="rv:flex rv:flex-col rv:gap-3" data-cy="reservations-calendar-agenda">
      {withBookings.map(({ day, bookings }) => (
        <section key={day} className="rv:flex rv:flex-col rv:gap-1">
          <h3 className={day === today ? 'rv:text-sm rv:font-semibold rv:text-accent' : 'rv:text-sm rv:font-semibold'}>
            {format.dayKey(day)}
          </h3>
          {bookings.map((booking) => (
            <BookingChip
              key={booking.id}
              reservation={booking}
              timezone={timezone}
              showUser={showUser}
              className="rv:py-1.5 rv:text-sm"
            />
          ))}
        </section>
      ))}
    </div>
  );
}
