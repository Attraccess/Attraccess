import { useState } from 'react';
import { monthOf } from '../lib/months';
import { BookingCalendar } from './BookingCalendar';
import { MonthPicker } from './MonthPicker';

interface Props {
  resourceId: number;
  durationMinutes: number;
  timezone: string;
  today: string;
  lastDay: string;
  /** The chosen day, `YYYY-MM-DD`; null until somebody chose one. */
  value: string | null;
  onSelect: (date: string) => void;
}

/** The first step of booking: the days of a month with their free marks, and a month picker to jump ahead. */
export function DayChoice({ value, today, ...rest }: Readonly<Props>) {
  const [month, setMonth] = useState(monthOf(value ?? today));
  const [picksMonth, setPicksMonth] = useState(false);
  return picksMonth ? (
    <MonthPicker
      month={month}
      chosen={monthOf(value ?? today)}
      today={today}
      lastDay={rest.lastDay}
      timezone={rest.timezone}
      onSelect={(next) => {
        setMonth(next);
        setPicksMonth(false);
      }}
    />
  ) : (
    <BookingCalendar
      {...rest}
      today={today}
      value={value}
      month={month}
      onPickMonth={(shown) => {
        setMonth(shown);
        setPicksMonth(true);
      }}
    />
  );
}
