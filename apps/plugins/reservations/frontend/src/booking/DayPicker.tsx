import { Button } from '@attraccess/plugins-frontend-ui';
import { Popover, PopoverContent, PopoverDialog } from '@heroui/react';
import { CalendarIcon } from 'lucide-react';
import { useState } from 'react';
import { useReservationsTranslations } from '../i18n';
import { monthOf } from '../lib/months';
import { useFormatters } from '../lib/useFormatters';
import { BookingCalendar } from './BookingCalendar';
import { DateNavigation } from './DateNavigation';
import { MonthPicker } from './MonthPicker';

interface Props {
  resourceId: number;
  reservationId?: number;
  durationMinutes: number;
  timezone: string;
  today: string;
  lastDay: string;
  /** The chosen day, `YYYY-MM-DD`. */
  value: string;
  /** The open days before and after; null at the ends, left out until they are known. */
  previousDay?: string | null;
  nextDay?: string | null;
  /** The open days around still belong to the day before: the arrows wait, but keep the keyboard focus. */
  isLoading?: boolean;
  onChange: (date: string) => void;
}

/** The day: arrows to the next open days, Today, and a calendar with a month picker behind the date. */
export function DayPicker(props: Readonly<Props>) {
  const { timezone, today, lastDay, value, previousDay, nextDay, onChange } = props;
  const { t } = useReservationsTranslations();
  const format = useFormatters(timezone);
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(monthOf(value));
  const [picksMonth, setPicksMonth] = useState(false);

  const toggle = (next: boolean) => {
    setOpen(next);
    if (!next) return;
    setPicksMonth(false);
    setMonth(monthOf(value));
  };
  const goTo = (date: string | null | undefined) =>
    date
      ? () => {
          if (!props.isLoading) onChange(date);
        }
      : undefined;
  const label = value === today ? t('booking.todayOn', { day: format.dayKey(value) }) : format.dayKey(value);

  return (
    <DateNavigation
      previousLabel={t('booking.previousDay')}
      nextLabel={t('booking.nextDay')}
      onPrevious={goTo(previousDay)}
      onNext={goTo(nextDay)}
      onToday={value === today ? undefined : () => onChange(today)}
    >
      <Popover isOpen={open} onOpenChange={toggle}>
        <Button
          size="sm"
          variant="secondary"
          className="rv:w-full rv:min-w-0 rv:px-2"
          aria-label={t('booking.dayButton', { day: label })}
          data-cy="reservations-booking-day"
        >
          <CalendarIcon className="rv:hidden rv:size-4 rv:sm:block" />
          {label}
        </Button>
        <PopoverContent placement="bottom" className="rv:max-w-[calc(100vw-1rem)] rv:overflow-y-auto">
          <PopoverDialog
            className="rv:w-78 rv:max-w-full rv:p-3"
            aria-label={picksMonth ? t('booking.pickMonth') : t('booking.pickDayTitle')}
          >
            {picksMonth ? (
              <MonthPicker
                month={month}
                chosen={monthOf(value)}
                today={today}
                lastDay={lastDay}
                timezone={timezone}
                onSelect={(next) => {
                  setMonth(next);
                  setPicksMonth(false);
                }}
              />
            ) : (
              <BookingCalendar
                resourceId={props.resourceId}
                reservationId={props.reservationId}
                durationMinutes={props.durationMinutes}
                timezone={timezone}
                today={today}
                lastDay={lastDay}
                value={value}
                month={month}
                autoFocus
                onPickMonth={(shown) => {
                  setMonth(shown);
                  setPicksMonth(true);
                }}
                onSelect={(date) => {
                  setOpen(false);
                  onChange(date);
                }}
              />
            )}
          </PopoverDialog>
        </PopoverContent>
      </Popover>
    </DateNavigation>
  );
}
