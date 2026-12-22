import { formatMonth } from '../lib/months';
import type { CalendarView } from './calendarPeriod';

/** "December 2026" for a month, "14 – 20 Dec 2026" for a week, "Thu, 17 December 2026" for a day. */
export function periodTitle(view: CalendarView, days: readonly string[], date: string, locale: string): string {
  if (view === 'month') return formatMonth(date.slice(0, 7), locale);
  const utc = (key: string) => new Date(`${key}T12:00:00Z`);
  if (view === 'day') {
    return new Intl.DateTimeFormat(locale, { timeZone: 'UTC', dateStyle: 'full' }).format(utc(date));
  }
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).formatRange(utc(days[0]), utc(days[days.length - 1]));
}
