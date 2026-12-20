import { useReservationsTranslations } from '../i18n';
import type { Reservation } from '../lib/types';
import { useFormatters } from '../lib/useFormatters';
import { BookingChip } from './BookingChip';
import { DayHeading } from './DayHeading';
import { bookingsOnDay, hourWindowOf, laneLayout, placeOnDay } from './calendarPeriod';

const HOUR_REM = 3;

interface Props {
  items: readonly Reservation[];
  days: readonly string[];
  today: string;
  timezone: string | null;
  showUser: boolean;
}

/** All resources in one calendar: a column per day, hours downwards, overlapping bookings side by side. */
export function TimeGrid({ items, days, today, timezone, showUser }: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  const format = useFormatters(timezone);
  const window = hourWindowOf(items, days, format.zone);
  const hours = Array.from({ length: window.last - window.first }, (_, i) => window.first + i);
  const height = `${hours.length * HOUR_REM}rem`;
  const columns = `3.5rem repeat(${days.length}, minmax(0, 1fr))`;

  return (
    <div className="rv:overflow-x-auto" data-cy="reservations-calendar-grid">
      <div
        role="grid"
        aria-label={t('calendar.layouts.single')}
        className="rv:grid"
        style={{ gridTemplateColumns: columns, minWidth: days.length > 1 ? '42rem' : undefined }}
      >
        <div role="row" className="rv:contents">
          <div role="columnheader" aria-label={t('calendar.time')} />
          {days.map((day) => (
            <DayHeading key={day} day={day} today={today} timezone={timezone} />
          ))}
        </div>
        <div role="row" className="rv:contents">
          <div role="rowheader" aria-hidden className="rv:relative" style={{ height }}>
            {hours.map((hour, i) => (
              <span
                key={hour}
                className="rv:absolute rv:right-2 rv:text-xs rv:text-muted"
                style={{ top: `${i * HOUR_REM}rem` }}
              >
                {`${String(hour).padStart(2, '0')}:00`}
              </span>
            ))}
          </div>
          {days.map((day) => {
            const bookings = bookingsOnDay(items, day, format.zone);
            const lanes = laneLayout(bookings);
            return (
              <div
                key={day}
                role="gridcell"
                className="rv:relative rv:border-l rv:border-separator"
                style={{
                  height,
                  backgroundImage: 'linear-gradient(to bottom, var(--separator) 1px, transparent 1px)',
                  backgroundSize: `100% ${HOUR_REM}rem`,
                }}
                data-cy={`reservations-calendar-column-${day}`}
              >
                {bookings.map((booking) => {
                  const { offset, size } = placeOnDay(booking, day, window, format.zone);
                  const { lane, lanes: count } = lanes.get(booking.id) ?? { lane: 0, lanes: 1 };
                  return (
                    <BookingChip
                      key={booking.id}
                      reservation={booking}
                      timezone={timezone}
                      showUser={showUser}
                      className="rv:absolute rv:whitespace-normal"
                      style={{
                        top: `${offset}%`,
                        height: `max(${size}%, 1.25rem)`,
                        left: `calc(${(lane / count) * 100}% + 2px)`,
                        width: `calc(${100 / count}% - 4px)`,
                      }}
                    />
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
