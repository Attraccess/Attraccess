import { Button } from '@attraccess/plugins-frontend-ui';
import {
  Calendar,
  CalendarGrid,
  CalendarGridBody,
  CalendarGridHeader,
  CalendarHeaderCell,
  I18nProvider,
} from '@heroui/react';
import { Time, parseDate, toCalendarDate, toCalendarDateTime, toZoned } from '@internationalized/date';
import { useId, useMemo, useState } from 'react';
import { useReservationsTranslations } from '../i18n';
import { addMonths, formatMonth, monthOf } from '../lib/months';
import { useBookingMonth } from '../lib/queries';
import type { DayMark } from '../lib/types';
import { useFormatters } from '../lib/useFormatters';
import { LoadError } from '../shared/LoadError';
import { CalendarDay } from './CalendarDay';
import { CalendarLegend } from './CalendarLegend';
import { DateNavigation } from './DateNavigation';

interface Props {
  resourceId: number;
  /** Set while this booking changes: its own time then counts as free. */
  reservationId?: number;
  durationMinutes: number;
  timezone: string;
  today: string;
  lastDay: string;
  /** The chosen day, `YYYY-MM-DD`; null while none is chosen. */
  value: string | null;
  /** The month to open with, `YYYY-MM`. */
  month: string;
  /** Takes the keyboard focus on opening: in a popover, not in the middle of a form. */
  autoFocus?: boolean;
  onSelect: (date: string) => void;
  onPickMonth: (shownMonth: string) => void;
}

/** One month of days, marked by how much of each is free for the duration. Days without a free time cannot be chosen. */
export function BookingCalendar(props: Readonly<Props>) {
  const { resourceId, reservationId, durationMinutes, timezone, today, lastDay, value, onSelect, onPickMonth } = props;
  const { t } = useReservationsTranslations();
  const format = useFormatters(timezone);
  const legendId = useId();
  const [focused, setFocused] = useState(value && monthOf(value) === props.month ? value : `${props.month}-01`);
  const month = monthOf(focused);
  const query = useBookingMonth({ resourceId, reservationId, month, durationMinutes });
  const marks = useMemo(() => new Map(query.data?.days.map(({ date, mark }) => [date, mark])), [query.data]);
  const markOf = (date: string): DayMark => marks.get(date) ?? 'none';

  const first = monthOf(today);
  // A booking may lie beyond the last bookable day when the rules changed after it was made.
  const last = [monthOf(lastDay), value ? monthOf(value) : first, props.month].sort()[2];
  const minValue = useMemo(() => parseDate(`${first}-01`), [first]);
  const maxValue = useMemo(() => parseDate(`${addMonths(last, 1)}-01`).subtract({ days: 1 }), [last]);
  // With a zone, "today" in the spoken labels is the day in the plugin timezone.
  const selected = useMemo(
    () => (value ? toZoned(toCalendarDateTime(parseDate(value), new Time(12)), timezone) : null),
    [value, timezone],
  );
  const show = (next: string) => () => setFocused(`${next}-01`);

  return (
    <div className="rv:flex rv:flex-col rv:gap-3" data-cy="reservations-calendar">
      <DateNavigation
        previousLabel={t('booking.previousMonth')}
        nextLabel={t('booking.nextMonth')}
        onPrevious={month > first ? show(addMonths(month, -1)) : undefined}
        onNext={month < last ? show(addMonths(month, 1)) : undefined}
        onToday={month === first ? undefined : show(first)}
      >
        <Button
          size="sm"
          variant="secondary"
          className="rv:w-full rv:min-w-0"
          aria-label={t('booking.monthButton', { month: formatMonth(month, format.locale) })}
          onPress={() => onPickMonth(month)}
          data-cy="reservations-calendar-month"
        >
          {formatMonth(month, format.locale)}
        </Button>
      </DateNavigation>
      <I18nProvider locale={format.locale}>
        <Calendar
          aria-label={t('booking.pickDay', { duration: format.duration(durationMinutes) })}
          aria-busy={query.isPending}
          className={`rv:w-full rv:max-w-full ${query.isPending ? 'rv:animate-pulse rv:opacity-50' : ''}`}
          autoFocus={props.autoFocus}
          firstDayOfWeek="mon"
          minValue={minValue}
          maxValue={maxValue}
          value={selected}
          focusedValue={parseDate(focused)}
          onFocusChange={(date) => setFocused(toCalendarDate(date).toString())}
          isDateUnavailable={(date) => markOf(toCalendarDate(date).toString()) === 'none'}
          onChange={(date) => onSelect(toCalendarDate(date).toString())}
        >
          <CalendarGrid>
            <CalendarGridHeader>{(day) => <CalendarHeaderCell>{day}</CalendarHeaderCell>}</CalendarGridHeader>
            <CalendarGridBody>
              {(date) => {
                const key = date.toString();
                return <CalendarDay date={date} mark={markOf(key)} isToday={key === today} legendId={legendId} />;
              }}
            </CalendarGridBody>
          </CalendarGrid>
        </Calendar>
      </I18nProvider>
      {query.isError && (
        <LoadError title={t('booking.monthFailed')} error={query.error} onRetry={() => void query.refetch()} />
      )}
      <CalendarLegend id={legendId} />
    </div>
  );
}
