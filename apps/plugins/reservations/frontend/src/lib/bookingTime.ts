// The time a person picks in the booking dialogs. Which times are free is the server's answer (`BookingDay`,
// `BookingOptions`); here it is only looked up, never worked out again.
import { formatTime, localDateOf, localTimeKey, toDateKey } from './time';
import type { BookingDay, BookingOptions, TimeSpan } from './types';

const MINUTE_MS = 60_000;

/** The day on screen and the start somebody asked for. The server offers the free start closest to it. */
export interface WantedTime {
  /** `YYYY-MM-DD` */
  date: string;
  /** Local `HH:mm`; stays when the day changes. Without it the server starts from noon. */
  near?: string;
  /** The exact start, where `near` is not enough: an hour that the clock repeats. */
  startTime?: string;
}

export const wantedAt = (startTime: string, timezone: string): WantedTime => {
  const start = new Date(startTime);
  return { date: toDateKey(localDateOf(start, timezone)), near: localTimeKey(start, timezone), startTime };
};

/** The free start that is selected, or null when the day has none. */
export function chosenStart(day: BookingDay | undefined, wanted: WantedTime): string | null {
  if (!day) return null;
  return wanted.startTime && day.starts.includes(wanted.startTime) ? wanted.startTime : day.startTime;
}

/** The free start whose booking has its middle closest to `at`: where somebody clicked. */
export function startNear(day: BookingDay, at: number): string | null {
  const wanted = at - (day.durationMinutes * MINUTE_MS) / 2;
  const distance = (start: string) => Math.abs(new Date(start).getTime() - wanted);
  return day.starts.reduce<string | null>(
    (best, start) => (best === null || distance(start) < distance(best) ? start : best),
    null,
  );
}

export const minutesOf = (span: TimeSpan): number =>
  Math.round((new Date(span.endTime).getTime() - new Date(span.startTime).getTime()) / MINUTE_MS);

export const spanFrom = (startTime: string, minutes: number): TimeSpan => ({
  startTime,
  endTime: new Date(new Date(startTime).getTime() + minutes * MINUTE_MS).toISOString(),
});

export const isSameSpan = (a: TimeSpan, b: TimeSpan): boolean => a.startTime === b.startTime && a.endTime === b.endTime;

/** Whether `span` lies inside `outer`: a change like that only gives time back. */
export const isInside = (span: TimeSpan, outer: TimeSpan): boolean =>
  new Date(span.startTime) >= new Date(outer.startTime) && new Date(span.endTime) <= new Date(outer.endTime);

export type DurationLimits = Pick<BookingOptions, 'minDurationMinutes' | 'maxDurationMinutes' | 'timeStepMinutes'>;

/** Every duration the resource allows. */
export function allowedDurations(limits: DurationLimits): number[] {
  const { minDurationMinutes, maxDurationMinutes, timeStepMinutes: step } = limits;
  const first = Math.ceil(minDurationMinutes / step);
  const last = Math.max(first, Math.floor(maxDurationMinutes / step));
  return Array.from({ length: last - first + 1 }, (_, index) => (first + index) * step);
}

/** The free starts as a list of clock times. An hour that the clock repeats names its zone to tell the two apart. */
export function startOptions(starts: string[], timezone: string, locale: string): { key: string; label: string }[] {
  const times = starts.map((start) => formatTime(start, timezone, locale));
  const zoned = new Intl.DateTimeFormat(locale, {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  });
  return starts.map((key, index) => ({
    key,
    label: times.indexOf(times[index]) === times.lastIndexOf(times[index]) ? times[index] : zoned.format(new Date(key)),
  }));
}
