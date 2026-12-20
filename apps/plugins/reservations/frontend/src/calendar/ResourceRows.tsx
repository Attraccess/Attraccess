import { useReservationsTranslations } from '../i18n';
import type { Reservation } from '../lib/types';
import { useFormatters } from '../lib/useFormatters';
import { BookingChip } from './BookingChip';
import { DayHeading } from './DayHeading';
import { HourScale } from './HourScale';
import { bookingsOnDay, hourWindowOf } from './calendarPeriod';
import { ResourceTimeline } from './ResourceTimeline';
import { resourcesOf } from './resourcesOf';

interface Props {
  items: readonly Reservation[];
  /** One day (a timeline per resource) or seven (a cell per resource and day). */
  days: readonly string[];
  today: string;
  timezone: string | null;
  showUser: boolean;
}

/** A row per resource that has bookings in the period, so free and busy machines compare at a glance. */
export function ResourceRows({ items, days, today, timezone, showUser }: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  const format = useFormatters(timezone);
  const resources = resourcesOf(items);
  const single = days.length === 1;
  const window = hourWindowOf(items, days, format.zone);
  const columns = single
    ? 'minmax(8rem, 12rem) minmax(0, 1fr)'
    : `minmax(8rem, 12rem) repeat(${days.length}, minmax(0, 1fr))`;

  return (
    <div className="rv:overflow-x-auto" data-cy="reservations-calendar-rows">
      <div
        role="grid"
        aria-label={t('calendar.layouts.rows')}
        className="rv:grid rv:min-w-[42rem]"
        style={{ gridTemplateColumns: columns }}
      >
        <div role="row" className="rv:contents">
          <div role="columnheader" className="rv:px-2 rv:pb-1 rv:text-xs rv:text-muted">
            {t('calendar.resource')}
          </div>
          {single ? (
            <div role="columnheader" aria-label={format.dayKey(days[0])}>
              <HourScale window={window} />
            </div>
          ) : (
            days.map((day) => <DayHeading key={day} day={day} today={today} timezone={timezone} />)
          )}
        </div>
        {resources.map((resource) => {
          const own = items.filter((item) => item.resourceId === resource.id);
          return (
            <div
              key={resource.id}
              role="row"
              className="rv:contents"
              data-cy={`reservations-calendar-row-${resource.id}`}
            >
              <div
                role="rowheader"
                className="rv:truncate rv:border-t rv:border-separator rv:p-2 rv:text-sm rv:font-medium"
              >
                {resource.name}
              </div>
              {single ? (
                <ResourceTimeline
                  items={bookingsOnDay(own, days[0], format.zone)}
                  day={days[0]}
                  timezone={timezone}
                  showUser={showUser}
                  window={window}
                />
              ) : (
                days.map((day) => (
                  <div
                    key={day}
                    role="gridcell"
                    className="rv:flex rv:min-w-0 rv:flex-col rv:gap-1 rv:border-t rv:border-l rv:border-separator rv:p-1"
                  >
                    {bookingsOnDay(own, day, format.zone).map((booking) => (
                      <BookingChip
                        key={booking.id}
                        reservation={booking}
                        timezone={timezone}
                        showUser={showUser}
                        hideResource
                      />
                    ))}
                  </div>
                ))
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
