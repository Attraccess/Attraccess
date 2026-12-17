import type { Occupant } from '../reservations/occupancy';
import { type LocalDate, addLocalDays, compareLocalDates, wallClockToDate } from '../time/zone';
import { nearestDuration, nextDuration } from './durations';
import { type Span, merge, overlapsAny } from './intervals';
import { type DayBounds, type MaintenanceWindow, type Planner, closest, isClosedOn } from './planner';

export type SegmentKind = 'free' | 'reserved' | 'maintenance' | 'unavailable' | 'own';

export interface Segment {
  start: Date;
  end: Date;
  kind: SegmentKind;
}

export interface PlannedDayQuery {
  day: LocalDate;
  durationMinutes: number;
  /** Wanted local start in minutes since midnight; the closest free start is chosen. */
  nearMinutes?: number;
  /** The exact wanted start instead of `nearMinutes`; tells the two passes of a repeated hour apart. */
  nearStart?: Date;
  /** Set to change this booking instead of making a new one. */
  reservationId?: number;
}

export interface DayPlan {
  day: LocalDate;
  today: LocalDate;
  lastDay: LocalDate;
  /** The days the arrows lead to; null at the ends. Closed days are skipped. */
  previousDay: LocalDate | null;
  nextDay: LocalDate | null;
  bar: DayBounds;
  /** Covers the bar without gaps. */
  segments: Segment[];
  /**
   * Maintenance windows that overlap the bar, or a booking of this duration that starts on it and ends after it.
   * Times inside them can be booked; clients warn.
   */
  maintenance: MaintenanceWindow[];
  durationMinutes: number;
  /** Every free start of the day for this duration. */
  starts: Date[];
  /** The chosen start; null when nothing on this day is long enough. */
  start: Date | null;
  /** The next shorter and longer duration that fits from here; null when there is none. */
  shorterMinutes: number | null;
  longerMinutes: number | null;
  /** The longest duration from the chosen start. */
  longestMinutes: number | null;
}

/** The middle of the day: where the choice starts when there was none before. */
export const DEFAULT_NEAR_MINUTES = 12 * 60;
const MINUTE_MS = 60_000;

export function planDay(planner: Planner, query: PlannedDayQuery & { today: LocalDate; isHolder: boolean }): DayPlan {
  const { settings, old } = planner.data;
  const { day, today, isHolder } = query;
  const durationMinutes = nearestDuration(settings, query.durationMinutes);
  const bar = planner.barOf(day);
  const running = old?.running ? old.startTime : null;
  const starts = running
    ? [running].filter((start) => planner.fits(start, durationMinutes))
    : planner.freeStarts(day, durationMinutes);
  const wanted = query.nearStart ?? localTime(day, query.nearMinutes ?? DEFAULT_NEAR_MINUTES, planner.data.timeZone);
  const start = running ?? closest(starts, wanted);
  const fits = (minutes: number) =>
    start ? planner.fits(start, minutes) : planner.freeStarts(day, minutes).length > 0;
  const longestMinutes = start ? planner.longestFrom(start) : null;
  // A running booking cannot end before now, so for it the shortest duration says nothing about the longer ones.
  const longestShorter = longestMinutes !== null && longestMinutes < durationMinutes ? longestMinutes : null;
  return {
    day,
    today,
    lastDay: planner.lastDay,
    previousDay: running ? null : step(planner, day, -1, today),
    nextDay: running ? null : step(planner, day, 1, today),
    bar,
    segments: segmentsOf(planner, bar, isHolder),
    maintenance: planner.maintenanceOver(
      reachOf(bar, start),
      new Date(bar.end.getTime() + durationMinutes * MINUTE_MS),
    ),
    durationMinutes,
    starts,
    start,
    shorterMinutes: nextDuration(settings, durationMinutes, -1, fits) ?? longestShorter,
    longerMinutes: nextDuration(settings, durationMinutes, 1, fits),
    longestMinutes,
  };
}

/** Where the times of the day can begin: on the bar, or before it for a running booking that keeps its start. */
const reachOf = (bar: DayBounds, start: Date | null): Date => (start && start < bar.start ? start : bar.start);

function localTime(day: LocalDate, minutes: number, timeZone: string): Date {
  return wallClockToDate({ ...day, hour: Math.floor(minutes / 60), minute: minutes % 60 }, timeZone);
}

/** The next day in this direction that is open, between today and the last bookable day. */
function step(planner: Planner, day: LocalDate, by: 1 | -1, today: LocalDate): LocalDate | null {
  const { lastDay } = planner;
  let next = addLocalDays(day, by);
  // From a day outside the range the arrow leads back into it.
  if (by > 0 && compareLocalDates(next, today) < 0) next = today;
  if (by < 0 && compareLocalDates(next, lastDay) > 0) next = lastDay;
  while (compareLocalDates(next, today) >= 0 && compareLocalDates(next, lastDay) <= 0) {
    if (!isClosedOn(planner.data.settings, next)) return next;
    next = addLocalDays(next, by);
  }
  return null;
}

function segmentsOf(planner: Planner, bar: DayBounds, isHolder: boolean): Segment[] {
  const start = bar.start.getTime();
  const end = bar.end.getTime();
  const own = isHolder ? ownSpans(planner.data.occupants, planner.data.userId) : [];
  // The first layer that covers a moment names it. Maintenance comes last: it never makes a time busy, so it only names
  // time that is otherwise free, and an open-ended one does not hide the bookings and closed hours behind it.
  const layers: { kind: SegmentKind; spans: Span[] }[] = [
    { kind: 'own', spans: own },
    { kind: 'reserved', spans: planner.taken },
    { kind: 'unavailable', spans: planner.unavailableIn(bar) },
    { kind: 'maintenance', spans: planner.maintenance },
  ];
  const cuts = layers.flatMap(({ spans }) => spans.flatMap((span) => [span.start, span.end]));
  const edges = [...new Set([start, ...cuts.filter((cut) => cut > start && cut < end), end])].sort((a, b) => a - b);
  const segments: Segment[] = [];
  for (let i = 1; i < edges.length; i += 1) {
    const part = { start: edges[i - 1], end: edges[i] };
    const kind = layers.find(({ spans }) => overlapsAny(spans, part))?.kind ?? 'free';
    const last = segments[segments.length - 1];
    if (last?.kind === kind) last.end = new Date(part.end);
    else segments.push({ start: new Date(part.start), end: new Date(part.end), kind });
  }
  return segments;
}

/** The person's own bookings and requested times, without buffers. */
const ownSpans = (occupants: Occupant[], userId: number): Span[] =>
  merge(
    occupants
      .filter((occupant) => occupant.userId === userId)
      .map(({ startTime, endTime }) => ({ start: startTime.getTime(), end: endTime.getTime() })),
  );
