// Timezone arithmetic for the booking UI. Mirrors the backend's rules on top of the
// platform `Intl` database; instants are UTC `Date`s, wall-clock values are explicit tuples.
import { detectLanguage } from '@attraccess/plugins-frontend-ui';

export interface LocalDate {
  year: number;
  month: number;
  day: number;
}

export interface WallClock extends LocalDate {
  hour: number;
  minute: number;
  second: number;
}

const DAY_MS = 86_400_000;
/** From this distance on a day is written with its year. */
const DAYS_WITHOUT_YEAR = 330;
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function getWallClock(date: Date, timeZone: string): WallClock {
  const parts = formatterFor(timeZone).formatToParts(date);
  const read = (type: string): number => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour') % 24,
    minute: read('minute'),
    second: read('second'),
  };
}

function wallOf(date: Date, timeZone: string): number {
  const wall = getWallClock(date, timeZone);
  return Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
}

function offsetMs(date: Date, timeZone: string): number {
  return wallOf(date, timeZone) - Math.floor(date.getTime() / 1000) * 1000;
}

/** Local wall clock -> UTC instant. Ambiguous times take the first occurrence, gaps shift forward. */
export function wallClockToDate(
  local: LocalDate & { hour?: number; minute?: number; second?: number },
  timeZone: string,
): Date {
  const target = Date.UTC(
    local.year,
    local.month - 1,
    local.day,
    local.hour ?? 0,
    local.minute ?? 0,
    local.second ?? 0,
  );
  const before = offsetMs(new Date(target - DAY_MS), timeZone);
  const after = offsetMs(new Date(target + DAY_MS), timeZone);
  const first = target - before;
  if (before === after || wallOf(new Date(first), timeZone) === target) return new Date(first);
  const second = target - after;
  if (wallOf(new Date(second), timeZone) === target) return new Date(second);
  return new Date(first);
}

export function localDateOf(date: Date, timeZone: string): LocalDate {
  const { year, month, day } = getWallClock(date, timeZone);
  return { year, month, day };
}

export function addLocalDays(date: LocalDate, days: number): LocalDate {
  const moved = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return { year: moved.getUTCFullYear(), month: moved.getUTCMonth() + 1, day: moved.getUTCDate() };
}

/** `HH:mm` on the local clock. */
export function localTimeKey(date: Date, timeZone: string): string {
  const wall = getWallClock(date, timeZone);
  return `${pad(wall.hour)}:${pad(wall.minute)}`;
}

const pad = (value: number) => String(value).padStart(2, '0');

/** `YYYY-MM-DD`, the value format of `<input type="date">`. */
export function toDateKey(date: LocalDate): string {
  return `${date.year}-${pad(date.month)}-${pad(date.day)}`;
}

export function fromDateKey(key: string): LocalDate | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

/** An instant in the middle of a `YYYY-MM-DD` day, to format or compare the day with. */
export function noonOf(dateKey: string, timeZone: string): Date {
  const day = fromDateKey(dateKey);
  return day ? wallClockToDate({ ...day, hour: 12 }, timeZone) : new Date(NaN);
}

export function startOfLocalDay(date: LocalDate, timeZone: string): Date {
  return wallClockToDate(date, timeZone);
}

// ---- Bookable hours ---------------------------------------------------------------------

export const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
export type Weekday = (typeof WEEKDAYS)[number];
export interface BookableRange {
  start: string;
  end: string;
}
export type BookableHours = Partial<Record<Weekday, BookableRange[]>>;

export const parseHm = (value: string): number => {
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
};

// ---- Formatting -------------------------------------------------------------------------

/** Creating a formatter is slow, and a list of times formats hundreds of them. */
const textFormatters = new Map<string, Intl.DateTimeFormat>();

function textFormatter(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = JSON.stringify([locale, options]);
  let formatter = textFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, options);
    textFormatters.set(key, formatter);
  }
  return formatter;
}

export function formatTime(date: Date | string, timeZone: string, locale: string): string {
  return textFormatter(locale, { timeZone, hour: '2-digit', minute: '2-digit' }).format(new Date(date));
}

export function formatDate(date: Date | string, timeZone: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { timeZone, weekday: 'short', day: '2-digit', month: '2-digit' }).format(
    new Date(date),
  );
}

export function formatDateTime(date: Date | string, timeZone: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(date));
}

/** "Thu 17 Dec"; far-off days also name the year. */
export function formatDay(date: Date | string, timeZone: string, locale: string): string {
  const far = Math.abs(new Date(date).getTime() - Date.now()) > DAYS_WITHOUT_YEAR * DAY_MS;
  return textFormatter(locale, {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(far ? { year: 'numeric' } : {}),
  }).format(new Date(date));
}

/** Whether a booking is over on the day it starts; one that ends at midnight is. */
export function endsOnStartDay(start: Date | string, end: Date | string, timeZone: string): boolean {
  const last = new Date(new Date(end).getTime() - 1);
  return toDateKey(localDateOf(new Date(start), timeZone)) === toDateKey(localDateOf(last, timeZone));
}

export function formatDayHeading(date: LocalDate, timeZone: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { timeZone, weekday: 'long', day: '2-digit', month: 'long' }).format(
    wallClockToDate({ ...date, hour: 12 }, timeZone),
  );
}

/** "1 h 15 min" in the UI language ("1 Std. 15 Min." in German). */
export function formatDuration(minutes: number, locale: string = detectLanguage()): string {
  const unit = (value: number, name: 'day' | 'hour' | 'minute') =>
    new Intl.NumberFormat(locale, { style: 'unit', unit: name, unitDisplay: 'short' }).format(value);
  const parts = [
    { value: Math.floor(minutes / 1440), name: 'day' as const },
    { value: Math.floor((minutes % 1440) / 60), name: 'hour' as const },
    { value: minutes % 60, name: 'minute' as const },
  ].filter((part) => part.value > 0);
  return parts.length === 0 ? unit(0, 'minute') : parts.map((part) => unit(part.value, part.name)).join(' ');
}

export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}
