import type { BookingTimes } from '../reservations/rules';
import { buffersFor, earliestStart, isShortening } from '../reservations/rules';
import type { ResourceSettings } from '../settings/settings.model';
import { WEEKDAYS, bookableIntervals, hasRestrictions, parseHm } from '../time/bookable-hours';
import { type LocalDate, addLocalDays, localDateOf, localMinutesOfDay, wallClockToDate, weekdayOf } from '../time/zone';
import type { Occupant } from '../reservations/occupancy';
import { durationBounds } from './durations';
import { type Span, isContained, merge, overlapsAny, takenSpans } from './intervals';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
/** From this share of a day's possible starts on, the calendar says "mostly free". */
const MOSTLY_FREE = 0.6;

/** A maintenance window; `endTime` null: no known end (open-ended, or the expected end has passed). */
export interface MaintenanceWindow {
  startTime: Date;
  endTime: Date | null;
}

export type DayMark = 'none' | 'some' | 'mostly';

/** What the planner needs to know about [from, to): the window its answers are valid for. */
export interface PlannerData {
  settings: ResourceSettings;
  timeZone: string;
  now: Date;
  userId: number;
  sessionLimit: number;
  /** Other bookings and requested times; never the booking that is being changed. */
  occupants: Occupant[];
  maintenance: MaintenanceWindow[];
  from: Date;
  to: Date;
  /** The booking that is being changed. */
  old?: BookingTimes & { running: boolean };
  /** What is chosen has to be approved by a manager, see `checkBookingRules`. */
  needsDecision?: boolean;
}

export interface DayBounds {
  start: Date;
  end: Date;
}

/** The last local day on which a booking may start. */
export const lastBookableDay = (settings: Pick<ResourceSettings, 'maxAdvanceDays'>, now: Date, timeZone: string) =>
  localDateOf(new Date(now.getTime() + settings.maxAdvanceDays * DAY_MS), timeZone);

/** Whether the opening hours leave the whole weekday out. */
export function isClosedOn(settings: Pick<ResourceSettings, 'bookableHours'>, day: LocalDate): boolean {
  const { bookableHours } = settings;
  return hasRestrictions(bookableHours) && (bookableHours[WEEKDAYS[weekdayOf(day)]]?.length ?? 0) === 0;
}

export function dayBounds(day: LocalDate, timeZone: string): DayBounds {
  return { start: wallClockToDate(day, timeZone), end: wallClockToDate(addLocalDays(day, 1), timeZone) };
}

/**
 * Answers "when is it free?" for one person, one resource and a window of time, with exactly the rules a booking or a
 * change is checked against (`checkBookingRules`, `SlotCheckService`). Pure: the reader and the web get the same
 * answers because both ask this class.
 */
export class Planner {
  readonly taken: Span[];
  /**
   * Maintenance only shows (day bar, warnings): it never makes a time busy, a booking may overlap it. An open end
   * runs to the end of time.
   */
  readonly maintenance: Span[];
  private readonly hours: Span[] | null;
  private readonly earliest: number;
  private readonly latest: number;

  constructor(readonly data: PlannerData) {
    const { settings, timeZone, now, from, to } = data;
    this.taken = takenSpans(data.occupants, data.sessionLimit, data.userId);
    this.maintenance = merge(
      data.maintenance.map((window) => ({
        start: window.startTime.getTime(),
        end: window.endTime?.getTime() ?? Number.MAX_SAFE_INTEGER,
      })),
    );
    this.hours = hasRestrictions(settings.bookableHours)
      ? bookableIntervals(settings.bookableHours, timeZone, from, to).map((range) => ({
          start: range.start.getTime(),
          end: range.end.getTime(),
        }))
      : null;
    const nowMs = now.getTime();
    this.earliest =
      settings.minLeadMinutes > 0
        ? nowMs + settings.minLeadMinutes * MINUTE_MS
        : earliestStart(now, data.needsDecision ?? false);
    this.latest = nowMs + settings.maxAdvanceDays * DAY_MS;
  }

  /** The last local day on which a booking may start. */
  get lastDay(): LocalDate {
    return lastBookableDay(this.data.settings, this.data.now, this.data.timeZone);
  }

  /** The maintenance windows that overlap [from, to), earliest first; `endTime` null: no known end. */
  maintenanceOver(from: Date, to: Date): MaintenanceWindow[] {
    return this.data.maintenance
      .filter((window) => window.startTime < to && (window.endTime === null || window.endTime > from))
      .map(({ startTime, endTime }) => ({ startTime, endTime }))
      .sort((a, b) => a.startTime.getTime() - b.startTime.getTime());
  }

  /** Whether a booking (or the changed one) may take [start, start + minutes). */
  fits(start: Date, minutes: number): boolean {
    const { old, now, settings } = this.data;
    if (!settings.enabled) return false;
    const keepsStart = old?.startTime.getTime() === start.getTime();
    if (old?.running && (!keepsStart || start.getTime() + minutes * MINUTE_MS <= now.getTime())) return false;
    if (!keepsStart && (start.getTime() < this.earliest || start.getTime() > this.latest)) return false;
    return this.hasRoom(start, minutes) && this.withinHours(start, minutes);
  }

  private spanFor(start: Date, minutes: number): { span: Span; shortening: boolean } {
    const { old, settings } = this.data;
    const end = new Date(start.getTime() + minutes * MINUTE_MS);
    const buffers = buffersFor(settings, old, start, end);
    return {
      span: {
        start: start.getTime() - buffers.bufferBeforeMinutes * MINUTE_MS,
        end: end.getTime() + buffers.bufferAfterMinutes * MINUTE_MS,
      },
      shortening: old !== undefined && isShortening(old, start, end),
    };
  }

  private hasRoom(start: Date, minutes: number): boolean {
    const { span, shortening } = this.spanFor(start, minutes);
    return shortening || !overlapsAny(this.taken, span);
  }

  private withinHours(start: Date, minutes: number): boolean {
    if (!this.hours) return true;
    const { span, shortening } = this.spanFor(start, minutes);
    // Ranges that touch stay separate (see `bookableIntervals`): no booking spans two of them.
    return shortening || isContained(this.hours, span);
  }

  /** Every start on the day's time grid that the opening hours allow for this duration, booked or not. */
  startsOf(day: LocalDate, minutes: number): Date[] {
    return gridOf(day, this.data.timeZone, this.data.settings.timeStepMinutes).filter((start) =>
      this.withinHours(start, minutes),
    );
  }

  /** The free starts of the day, earliest first. While changing, the current start is one even off today's grid. */
  freeStarts(day: LocalDate, minutes: number): Date[] {
    const { old, timeZone } = this.data;
    const starts = this.startsOf(day, minutes);
    const current = old?.startTime;
    if (current && sameDay(localDateOf(current, timeZone), day)) {
      if (!starts.some((start) => start.getTime() === current.getTime())) starts.push(current);
      starts.sort((a, b) => a.getTime() - b.getTime());
    }
    return starts.filter((start) => this.fits(start, minutes));
  }

  /** The calendar mark: the share of the day's possible starts that is still free. */
  markOf(day: LocalDate, minutes: number): DayMark {
    const free = this.freeStarts(day, minutes).length;
    if (free === 0) return 'none';
    const possible = this.startsOf(day, minutes).filter((start) => start.getTime() >= this.earliest).length;
    return free / Math.max(1, possible) >= MOSTLY_FREE ? 'mostly' : 'some';
  }

  /** The longest valid duration from this start, or null when not even the shortest fits. */
  longestFrom(start: Date): number | null {
    const { settings } = this.data;
    const { min, max } = durationBounds(settings);
    for (let minutes = max; minutes >= min; minutes -= settings.timeStepMinutes) {
      if (this.fits(start, minutes)) return minutes;
    }
    return null;
  }

  /** What the day's bar covers: from the first opening to the last closing, or the whole day. */
  barOf(day: LocalDate): DayBounds {
    const { settings, timeZone } = this.data;
    const bounds = dayBounds(day, timeZone);
    const ranges = settings.bookableHours[WEEKDAYS[weekdayOf(day)]] ?? [];
    if (!this.hours || ranges.length === 0) return bounds;
    const at = (minutes: number) =>
      minutes >= 1440
        ? bounds.end
        : wallClockToDate({ ...day, hour: Math.floor(minutes / 60), minute: minutes % 60 }, timeZone);
    return {
      start: at(Math.min(...ranges.map((range) => parseHm(range.start)))),
      end: at(Math.max(...ranges.map((range) => parseHm(range.end)))),
    };
  }

  /** Parts of [start, end) that cannot be booked for other reasons: closed, over, too soon or too far ahead. */
  unavailableIn(bar: DayBounds): Span[] {
    const start = bar.start.getTime();
    const end = bar.end.getTime();
    const closed: Span[] = [];
    let open = start;
    for (const range of merge(this.hours ?? [{ start, end }])) {
      if (range.end <= start || range.start >= end) continue;
      closed.push({ start: open, end: range.start });
      open = range.end;
    }
    closed.push({ start: open, end });
    const past = { start, end: Math.min(end, this.earliest) };
    const beyond = { start: Math.max(start, this.latest), end };
    return merge([...closed, past, ...(beyond.start > start ? [beyond] : this.latest < start ? [{ start, end }] : [])]);
  }
}

export const sameDay = (a: LocalDate, b: LocalDate): boolean =>
  a.year === b.year && a.month === b.month && a.day === b.day;

/**
 * Instants of the day whose local time is a multiple of the step. On the days the clocks change the local time jumps,
 * so those days are walked minute by minute.
 */
function gridOf(day: LocalDate, timeZone: string, step: number): Date[] {
  const { start, end } = dayBounds(day, timeZone);
  const length = (end.getTime() - start.getTime()) / MINUTE_MS;
  const starts: Date[] = [];
  const plain = length === 1440;
  for (let minute = 0; minute < length; minute += plain ? step : 1) {
    const at = new Date(start.getTime() + minute * MINUTE_MS);
    if (plain || localMinutesOfDay(at, timeZone) % step === 0) starts.push(at);
  }
  return starts;
}

/** The start closest to `wanted`; the first one of those that are equally close. */
export function closest(starts: Date[], wanted: Date): Date | null {
  const distance = (start: Date) => Math.abs(start.getTime() - wanted.getTime());
  return starts.reduce<Date | null>(
    (best, start) => (best === null || distance(start) < distance(best) ? start : best),
    null,
  );
}
