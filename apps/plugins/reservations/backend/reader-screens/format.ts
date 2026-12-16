import { LOCALES, cachedFormat, formatTime, pick } from '../notifications/format';
import type { ReaderClock } from '../reader-ui/texts';
import { type LocalDate, addLocalDays, compareLocalDates, localDateOf } from '../time/zone';

const MINUTE_MS = 60_000;
const DAY_MINUTES = 1440;
/** A day this far ahead is written with its year. */
const YEAR_AFTER_DAYS = 300;

/** Days are written from their UTC noon, so no time zone moves them. */
const noon = ({ year, month, day }: LocalDate) => new Date(Date.UTC(year, month - 1, day, 12));
const part = (day: LocalDate, clock: ReaderClock, options: Intl.DateTimeFormatOptions) =>
  cachedFormat(LOCALES[clock.lang], { ...options, timeZone: 'UTC' }).format(noon(day));

const dayAndMonth = (day: LocalDate, clock: ReaderClock) => part(day, clock, { day: 'numeric', month: 'short' });

const dayWithoutYear = (day: LocalDate, clock: ReaderClock) =>
  `${part(day, clock, { weekday: 'short' }).replace(/\.$/, '')} ${dayAndMonth(day, clock)}`;

/** `Thu 17 Dec` / `Do 17. Dez.`, with the year when the day is far away. */
export function dayText(day: LocalDate, clock: ReaderClock): string {
  const far = compareLocalDates(day, addLocalDays(todayOf(clock), YEAR_AFTER_DAYS)) > 0;
  return `${dayWithoutYear(day, clock)}${far ? ` ${day.year}` : ''}`;
}

/** `Today, 15 Dec`, otherwise like {@link dayText}. */
export const dayOrToday = (day: LocalDate, clock: ReaderClock): string =>
  compareLocalDates(day, todayOf(clock)) === 0
    ? `${pick(clock.lang, 'Today', 'Heute')}, ${dayAndMonth(day, clock)}`
    : dayText(day, clock);

/** `Tomorrow, Wed 16 Dec` for tomorrow, otherwise like {@link dayText}. */
export const dayOrTomorrow = (day: LocalDate, clock: ReaderClock): string =>
  compareLocalDates(day, addLocalDays(todayOf(clock), 1)) === 0
    ? `${pick(clock.lang, 'Tomorrow', 'Morgen')}, ${dayText(day, clock)}`
    : dayText(day, clock);

/** `January 2027` */
export const monthText = (day: LocalDate, clock: ReaderClock): string =>
  part(day, clock, { month: 'long', year: 'numeric' });

/** `Jan` / `Dez` */
export const shortMonth = (day: LocalDate, clock: ReaderClock): string =>
  part(day, clock, { month: 'short' }).replace(/\.$/, '');

/** `45 min`, `1 h` (`1 Std.`), `1:30 h`, `2 days`, `1 day 2 h`. The short `h` fits between the plus and minus buttons. */
export function durationText(minutes: number, clock: ReaderClock): string {
  const hour = pick(clock.lang, 'h', 'Std.');
  const days = Math.floor(minutes / DAY_MINUTES);
  const rest = minutes % DAY_MINUTES;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days} ${days === 1 ? pick(clock.lang, 'day', 'Tag') : pick(clock.lang, 'days', 'Tage')}`);
  if (rest > 0 && rest < 60) parts.push(`${rest} min`);
  else if (rest % 60 > 0) parts.push(`${Math.floor(rest / 60)}:${String(rest % 60).padStart(2, '0')} h`);
  else if (rest > 0) parts.push(`${rest / 60} ${hour}`);
  return parts.join(' ');
}

const sameLocalDay = (start: Date, end: Date, clock: ReaderClock) =>
  compareLocalDates(
    localDateOf(start, clock.timeZone),
    // A booking until midnight still belongs to the day it started on.
    localDateOf(new Date(Math.max(start.getTime(), end.getTime() - 1)), clock.timeZone),
  ) === 0;

/** `14:00-15:00`, or `22:00-Tue 14:00` when it ends on another day. */
export function timeRange(start: Date, end: Date, clock: ReaderClock): string {
  const from = formatTime(start, clock);
  const to = formatTime(end, clock);
  if (sameLocalDay(start, end, clock)) return `${from}-${to}`;
  const weekday = part(localDateOf(end, clock.timeZone), clock, { weekday: 'short' }).replace(/\.$/, '');
  return `${from}-${weekday} ${to}`;
}

/** `Thu 17 Dec, 14:00-15:00`, or `Thu 17 Dec, 14:00 - Sat 19 Dec, 10:00`. Fits on a button, so only the start has a year. */
export function fullRange(start: Date, end: Date, clock: ReaderClock): string {
  const day = dayText(localDateOf(start, clock.timeZone), clock);
  if (sameLocalDay(start, end, clock)) return `${day}, ${timeRange(start, end, clock)}`;
  const endDay = dayWithoutYear(localDateOf(end, clock.timeZone), clock);
  return `${day}, ${formatTime(start, clock)} - ${endDay}, ${formatTime(end, clock)}`;
}

export const todayOf = (clock: ReaderClock): LocalDate => localDateOf(clock.now, clock.timeZone);

export const plusMinutes = (start: Date, minutes: number): Date => new Date(start.getTime() + minutes * MINUTE_MS);

export const minutesBetween = (start: Date, end: Date): number =>
  Math.round((end.getTime() - start.getTime()) / MINUTE_MS);

/** `Thu 17 Dec, 14:00` */
export const dayAndTime = (at: Date, clock: ReaderClock): string =>
  `${dayText(localDateOf(at, clock.timeZone), clock)}, ${formatTime(at, clock)}`;
