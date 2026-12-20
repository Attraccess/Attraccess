import { Button } from '@attraccess/plugins-frontend-ui';
import { cn } from '@heroui/react';
import { useReservationsTranslations } from '../i18n';
import type { Reservation } from '../lib/types';
import { useFormatters } from '../lib/useFormatters';
import { BookingChip } from './BookingChip';
import { bookingsOnDay } from './calendarPeriod';
import { weekdayLabels } from './weekdayLabels';

const SHOWN_PER_DAY = 3;

interface Props {
  items: readonly Reservation[];
  /** Whole weeks, Monday first. */
  days: readonly string[];
  /** The month shown, `YYYY-MM`; days of the weeks around it are muted. */
  month: string;
  today: string;
  timezone: string | null;
  showUser: boolean;
  onOpenDay: (dateKey: string) => void;
}

/** A month of bookings, a week per row; a day's number, or "+n more", opens that day. */
export function MonthGrid({ items, days, month, today, timezone, showUser, onOpenDay }: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  const format = useFormatters(timezone);
  return (
    <div className="rv:overflow-x-auto" data-cy="reservations-calendar-month">
      <div role="grid" aria-label={t('calendar.views.month')} className="rv:grid rv:min-w-[42rem] rv:grid-cols-7">
        <div role="row" className="rv:contents">
          {weekdayLabels(format.locale).map((label) => (
            <div key={label} role="columnheader" className="rv:px-2 rv:pb-1 rv:text-xs rv:text-muted">
              {label}
            </div>
          ))}
        </div>
        {Array.from({ length: days.length / 7 }, (_, week) => (
          <div key={days[week * 7]} role="row" className="rv:contents">
            {days.slice(week * 7, week * 7 + 7).map((day) => {
              const bookings = bookingsOnDay(items, day, format.zone);
              const hidden = bookings.length - SHOWN_PER_DAY;
              return (
                <div
                  key={day}
                  role="gridcell"
                  className={cn(
                    'rv:flex rv:min-h-28 rv:min-w-0 rv:flex-col rv:gap-1 rv:border-t rv:border-separator rv:p-1',
                    !day.startsWith(month) && 'rv:opacity-50',
                  )}
                  data-cy={`reservations-calendar-day-${day}`}
                >
                  <Button
                    size="sm"
                    variant={day === today ? 'primary' : 'ghost'}
                    isIconOnly
                    aria-label={t('calendar.openDay', { day: format.dayKey(day) })}
                    onPress={() => onOpenDay(day)}
                    className="rv:self-start"
                  >
                    {Number(day.slice(8))}
                  </Button>
                  {bookings.slice(0, SHOWN_PER_DAY).map((booking) => (
                    <BookingChip key={booking.id} reservation={booking} timezone={timezone} showUser={showUser} />
                  ))}
                  {hidden > 0 && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onPress={() => onOpenDay(day)}
                      className="rv:self-start"
                      data-cy={`reservations-calendar-more-${day}`}
                    >
                      {t('calendar.more', { count: hidden })}
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
