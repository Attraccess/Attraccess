// Periods of the reservations calendar: which days a day, week or month view shows, and where a booking sits in them.
// Days are `YYYY-MM-DD` keys in the plugin timezone; weeks start on Monday.
import type { Reservation } from '../lib/types';
import { addLocalDays, fromDateKey, getWallClock, startOfLocalDay, toDateKey } from '../lib/time';

export const CALENDAR_VIEWS = ['day', 'week', 'month'] as const;
export type CalendarView = (typeof CALENDAR_VIEWS)[number];

export interface CalendarPeriod {
  /** The days shown, in order: one, seven, or the whole weeks around a month. */
  days: string[];
  from: Date;
  to: Date;
}

const keyPlus = (dateKey: string, days: number): string => {
  const day = fromDateKey(dateKey);
  return day ? toDateKey(addLocalDays(day, days)) : dateKey;
};

/** 0 for Monday … 6 for Sunday. */
export function weekdayOf(dateKey: string): number {
  const day = fromDateKey(dateKey);
  if (!day) return 0;
  return (new Date(Date.UTC(day.year, day.month - 1, day.day)).getUTCDay() + 6) % 7;
}

const mondayOf = (dateKey: string) => keyPlus(dateKey, -weekdayOf(dateKey));

const firstOfMonth = (dateKey: string) => `${dateKey.slice(0, 7)}-01`;

function lastOfMonth(dateKey: string): string {
  const day = fromDateKey(firstOfMonth(dateKey));
  if (!day) return dateKey;
  return toDateKey({ ...day, day: new Date(Date.UTC(day.year, day.month, 0)).getUTCDate() });
}

const daysFrom = (first: string, count: number) => Array.from({ length: count }, (_, i) => keyPlus(first, i));

export function periodOf(view: CalendarView, dateKey: string, timeZone: string): CalendarPeriod {
  let days: string[];
  if (view === 'day') days = [dateKey];
  else if (view === 'week') days = daysFrom(mondayOf(dateKey), 7);
  else {
    const first = mondayOf(firstOfMonth(dateKey));
    const last = keyPlus(mondayOf(lastOfMonth(dateKey)), 6);
    days = daysFrom(first, dayCount(first, last));
  }
  return { days, from: dayStart(days[0], timeZone), to: dayStart(keyPlus(days[days.length - 1], 1), timeZone) };
}

function dayCount(first: string, last: string): number {
  const a = fromDateKey(first);
  const b = fromDateKey(last);
  if (!a || !b) return 1;
  return Math.round((Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / 86_400_000) + 1;
}

/** The date shown after moving one period back (-1) or ahead (1); a month moves to its first day. */
export function shiftDate(view: CalendarView, dateKey: string, step: -1 | 1): string {
  if (view === 'day') return keyPlus(dateKey, step);
  if (view === 'week') return keyPlus(dateKey, 7 * step);
  const day = fromDateKey(firstOfMonth(dateKey));
  if (!day) return dateKey;
  const moved = new Date(Date.UTC(day.year, day.month - 1 + step, 1));
  return toDateKey({ year: moved.getUTCFullYear(), month: moved.getUTCMonth() + 1, day: 1 });
}

export function dayStart(dateKey: string, timeZone: string): Date {
  const day = fromDateKey(dateKey);
  return day ? startOfLocalDay(day, timeZone) : new Date(NaN);
}

/** The bookings that overlap a day, earliest first. */
export function bookingsOnDay(items: readonly Reservation[], dateKey: string, timeZone: string): Reservation[] {
  const start = dayStart(dateKey, timeZone).getTime();
  const end = dayStart(keyPlus(dateKey, 1), timeZone).getTime();
  return items.filter((item) => Date.parse(item.startTime) < end && Date.parse(item.endTime) > start);
}

export interface HourWindow {
  first: number;
  /** Exclusive. */
  last: number;
}

/**
 * The wall-clock hour (with fraction) an instant has on a day, 0 before the day and 24 after it. Read from the clock,
 * not from the time since midnight, so a booking sits under its hour label on the days the clocks change too.
 */
function wallHourOn(instant: number, dateKey: string, timeZone: string): number {
  if (instant <= dayStart(dateKey, timeZone).getTime()) return 0;
  if (instant >= dayStart(keyPlus(dateKey, 1), timeZone).getTime()) return 24;
  const { hour, minute, second } = getWallClock(new Date(instant), timeZone);
  return hour + minute / 60 + second / 3600;
}

/** 7:00 to 20:00, widened to whole hours around every booking of the days shown. */
export function hourWindowOf(items: readonly Reservation[], days: readonly string[], timeZone: string): HourWindow {
  let first = 7;
  let last = 20;
  for (const day of days) {
    for (const item of bookingsOnDay(items, day, timeZone)) {
      first = Math.min(first, Math.floor(wallHourOn(Date.parse(item.startTime), day, timeZone)));
      last = Math.max(last, Math.ceil(wallHourOn(Date.parse(item.endTime), day, timeZone)));
    }
  }
  return { first: Math.max(0, first), last: Math.min(24, Math.max(last, first + 1)) };
}

/** Where a booking sits on a day's hour window, as percentages of its length (clipped to the window). */
export function placeOnDay(
  item: Reservation,
  dateKey: string,
  window: HourWindow,
  timeZone: string,
): { offset: number; size: number } {
  const length = window.last - window.first;
  const clip = (hour: number) => Math.min(Math.max(hour, window.first), window.last);
  const from = clip(wallHourOn(Date.parse(item.startTime), dateKey, timeZone));
  const to = clip(wallHourOn(Date.parse(item.endTime), dateKey, timeZone));
  return { offset: ((from - window.first) / length) * 100, size: (Math.max(to - from, 0) / length) * 100 };
}

/**
 * Lanes for bookings that overlap: each booking gets the first lane free at its start; `lanes` is the number of lanes
 * of its group of overlapping bookings, so they can share the width.
 */
export function laneLayout(items: readonly Reservation[]): Map<number, { lane: number; lanes: number }> {
  const sorted = [...items].sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime));
  const result = new Map<number, { lane: number; lanes: number }>();
  let group: Reservation[] = [];
  let laneEnds: number[] = [];
  let groupEnd = -Infinity;
  const close = () => {
    for (const item of group) result.set(item.id, { lane: result.get(item.id)?.lane ?? 0, lanes: laneEnds.length });
    group = [];
    laneEnds = [];
  };
  for (const item of sorted) {
    const start = Date.parse(item.startTime);
    const end = Date.parse(item.endTime);
    if (start >= groupEnd) close();
    let lane = laneEnds.findIndex((laneEnd) => laneEnd <= start);
    if (lane === -1) lane = laneEnds.push(end) - 1;
    else laneEnds[lane] = end;
    result.set(item.id, { lane, lanes: 0 });
    group.push(item);
    groupEnd = Math.max(groupEnd, end);
  }
  close();
  return result;
}

export function isCalendarView(value: string | null): value is CalendarView {
  return (CALENDAR_VIEWS as readonly string[]).includes(value ?? '');
}
