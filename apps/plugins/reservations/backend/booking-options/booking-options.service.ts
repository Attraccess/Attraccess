import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import { Clock, PLUGIN_CONTEXT, RESERVATION_CLOCK } from '../constants';
import { AccessService, type CanBookResult } from '../reservations/access.service';
import type { ReservationActor } from '../reservations/actor';
import { DirectoryService } from '../reservations/directory.service';
import { ReservationError } from '../reservations/errors';
import { OccupancyService } from '../reservations/occupancy';
import { ReservationQueryService } from '../reservations/reservation-query.service';
import { ReservationService } from '../reservations/reservation.service';
import { ReservationStore } from '../reservations/reservation.store';
import { isRunning } from '../reservations/running';
import { GlobalSettingsService } from '../settings/global-settings.service';
import { ResourceSettingsService } from '../settings/resource-settings.service';
import type { ResourceSettings } from '../settings/settings.model';
import type { ReservationRow } from '../storage/reservation-table';
import { type LocalDate, addLocalDays, compareLocalDates, localDateOf } from '../time/zone';
import { type DayPlan, type PlannedDayQuery, planDay } from './day-plan';
import { defaultDuration, durationBounds, durationPresets, nearestDuration } from './durations';
import { maintenanceDuring } from './maintenance';
import { type DayMark, type MaintenanceWindow, Planner, closest, dayBounds, lastBookableDay } from './planner';
import { SuggestionCollector, type Suggestion, preselected, suggestForDay } from './suggestions';

const DAY_MS = 86_400_000;
/** Data is loaded for this much more than the asked days: a booking may last a week and has buffers. */
const MARGIN_MS = 10 * DAY_MS;
/** The suggestions look at the next two weeks first and go further only while something is missing. */
const FIRST_CHUNK_DAYS = 14;
const CHUNK_DAYS = 62;
/** How far around a taken time the nearest free one is looked for. */
const NEAREST_RINGS = [7, 62] as const;

export interface BookingOptions {
  timeZone: string;
  now: Date;
  today: LocalDate;
  /** The last day on which a booking may start. */
  lastDay: LocalDate;
  settings: ResourceSettings;
  canBook: CanBookResult;
  /** The caller's bookings of the resource that are not over, nearest first. */
  ownBookings: ReservationRow[];
  presets: number[];
  durationMinutes: number;
  suggestions: Suggestion[];
  /** Index into `suggestions`; -1 when there are none. */
  preselected: number;
  /** Nothing is free for this duration, but something is for the shortest preset. */
  shorterHelps: boolean;
  /** Maintenance from now to the last bookable day. A booking may overlap it; clients warn. */
  maintenance: MaintenanceWindow[];
}

export interface MonthPlan {
  today: LocalDate;
  lastDay: LocalDate;
  days: { day: LocalDate; mark: DayMark }[];
}

/** Whose booking is planned, on which resource, and which booking changes. */
interface Subject {
  settings: ResourceSettings;
  timeZone: string;
  now: Date;
  holderId: number;
  sessionLimit: number;
  /** The caller books or changes for themselves; only then their other bookings are marked as "yours". */
  isHolder: boolean;
  old?: ReservationRow;
}

/**
 * The free times the web and the readers offer: suggestions, the days of a month, the bar of a day and the nearest
 * free time. Computed here once for both, from the rules a booking is checked against.
 */
@Injectable()
export class BookingOptionsService {
  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(ResourceSettingsService) private readonly settings: ResourceSettingsService,
    @Inject(GlobalSettingsService) private readonly globalSettings: GlobalSettingsService,
    @Inject(DirectoryService) private readonly directory: DirectoryService,
    @Inject(OccupancyService) private readonly occupancy: OccupancyService,
    @Inject(ReservationStore) private readonly store: ReservationStore,
    @Inject(ReservationService) private readonly reservations: ReservationService,
    @Inject(ReservationQueryService) private readonly queries: ReservationQueryService,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(RESERVATION_CLOCK) private readonly clock: Clock,
  ) {}

  /** Durations, suggestions, limits and own bookings: everything the first step of booking shows. */
  async options(
    actor: ReservationActor,
    resourceId: number,
    wantedMinutes?: number,
    chosenDay?: LocalDate,
  ): Promise<BookingOptions> {
    const subject = await this.subject(actor, resourceId);
    const { settings, now, timeZone } = subject;
    const canBook = settings.enabled
      ? await this.queries.canBook(actor, resourceId, settings, await this.access.isManager(actor, resourceId))
      : ({ allowed: false, reason: 'RESERVATIONS_DISABLED' } as const);
    const durationMinutes =
      wantedMinutes === undefined ? defaultDuration(settings) : nearestDuration(settings, wantedMinutes);
    const suggest = (minutes: number) =>
      chosenDay ? this.suggestOnDay(subject, chosenDay, minutes) : this.suggest(subject, minutes);
    const suggestions = canBook.allowed ? await suggest(durationMinutes) : [];
    const presets = durationPresets(settings);
    const shorterHelps =
      canBook.allowed &&
      suggestions.length === 0 &&
      presets[0] < durationMinutes &&
      (await suggest(presets[0])).length > 0;
    const lastDay = lastDayOf(subject);
    return {
      timeZone,
      now,
      today: localDateOf(now, timeZone),
      lastDay,
      settings,
      canBook,
      ownBookings: await this.store.findLiveForUser(actor.userId, resourceId, now),
      presets,
      durationMinutes,
      suggestions,
      preselected: preselected(suggestions),
      shorterHelps,
      maintenance: await this.maintenanceAhead(subject, lastDay),
    };
  }

  private async maintenanceAhead(subject: Subject, lastDay: LocalDate): Promise<MaintenanceWindow[]> {
    const { settings, timeZone, now } = subject;
    const windows = await this.context.resourceAccess.getMaintenanceWindows(
      settings.resourceId,
      now,
      dayBounds(lastDay, timeZone).end,
    );
    return earliestFirst(windows);
  }

  /**
   * The maintenance windows [start, end) overlaps, earliest first; `endTime` null: no known end. Only these: a reader
   * warns about them before booking without planning the whole day.
   */
  async maintenanceOver(resourceId: number, start: Date, end: Date): Promise<MaintenanceWindow[]> {
    if (start.getTime() >= end.getTime()) return [];
    const windows = await this.context.resourceAccess.getMaintenanceWindows(resourceId, start, end);
    return earliestFirst(maintenanceDuring(windows, start, end));
  }

  /** The suggestions of one chosen day (`suggestForDay`). */
  private async suggestOnDay(subject: Subject, day: LocalDate, minutes: number): Promise<Suggestion[]> {
    const planner = await this.planner(subject, day, day);
    return suggestForDay(planner.freeStarts(day, minutes), subject.timeZone, minutes);
  }

  private async suggest(subject: Subject, minutes: number): Promise<Suggestion[]> {
    const today = localDateOf(subject.now, subject.timeZone);
    const lastDay = lastDayOf(subject);
    const collector = new SuggestionCollector(today, subject.timeZone, minutes);
    let day = today;
    for (let size = FIRST_CHUNK_DAYS; compareLocalDates(day, lastDay) <= 0; size = CHUNK_DAYS) {
      const planner = await this.planner(subject, day, addLocalDays(day, size - 1));
      for (let i = 0; i < size && compareLocalDates(day, lastDay) <= 0; i += 1, day = addLocalDays(day, 1)) {
        if (collector.add(day, planner.freeStarts(day, minutes))) return collector.result();
      }
    }
    return collector.result();
  }

  /** The marks of every day of a month for a duration. */
  async month(
    actor: ReservationActor,
    resourceId: number,
    query: { year: number; month: number; durationMinutes: number; reservationId?: number },
  ): Promise<MonthPlan> {
    const subject = await this.subject(actor, resourceId, query.reservationId);
    const first = { year: query.year, month: query.month, day: 1 };
    const today = localDateOf(subject.now, subject.timeZone);
    const lastDay = lastDayOf(subject);
    const days: LocalDate[] = [];
    for (let day = first; day.month === first.month; day = addLocalDays(day, 1)) days.push(day);
    const planner = await this.planner(subject, first, days[days.length - 1]);
    const minutes = nearestDuration(subject.settings, query.durationMinutes);
    const selectable = (day: LocalDate) =>
      subject.settings.enabled && compareLocalDates(day, today) >= 0 && compareLocalDates(day, lastDay) <= 0;
    return {
      today,
      lastDay,
      days: days.map((day) => ({ day, mark: selectable(day) ? planner.markOf(day, minutes) : 'none' })),
    };
  }

  /** One day as a bar with its free starts and the one closest to the wanted time. */
  async day(actor: ReservationActor, resourceId: number, query: PlannedDayQuery): Promise<DayPlan> {
    const subject = await this.subject(actor, resourceId, query.reservationId);
    // A running booking only moves its end, so the day to show is the one it would end on.
    const day = subject.old && isRunning(subject.old, subject.now) ? endDayOf(subject, query) : query.day;
    const planner = await this.planner(subject, day, day);
    return planDay(planner, {
      ...query,
      day,
      today: localDateOf(subject.now, subject.timeZone),
      isHolder: subject.isHolder,
    });
  }

  /**
   * The free start closest to a time that just turned out to be taken, also across midnight; null when there is none
   * around. The booking's own current time is no answer: the person asked for another one.
   */
  async nearest(
    actor: ReservationActor,
    resourceId: number,
    query: { start: Date; durationMinutes: number; reservationId?: number },
  ): Promise<Date | null> {
    const subject = await this.subject(actor, resourceId, query.reservationId);
    if (!subject.settings.enabled) return null;
    const { start, durationMinutes } = query;
    const { old, timeZone } = subject;
    const unchanged = (free: Date) =>
      old !== undefined &&
      free.getTime() === old.startTime.getTime() &&
      durationMinutes * 60_000 === old.endTime.getTime() - old.startTime.getTime();
    const away = (from: Date) => Math.abs(from.getTime() - start.getTime());
    const centre = localDateOf(start, subject.timeZone);
    for (const radius of NEAREST_RINGS) {
      const planner = await this.planner(subject, addLocalDays(centre, -radius), addLocalDays(centre, radius));
      let best: Date | null = null;
      for (let days = 0; days <= radius; days += 1) {
        const seen = days === 0 ? [centre] : [addLocalDays(centre, days), addLocalDays(centre, -days)];
        const free = seen.flatMap((day) => planner.freeStarts(day, durationMinutes)).filter((at) => !unchanged(at));
        // Of two starts equally far away the later one: "taken, next free" reads forward.
        const latestFirst = [...free, ...(best ? [best] : [])].sort((a, b) => b.getTime() - a.getTime());
        best = closest(latestFirst, start);
        const first = dayBounds(addLocalDays(centre, -days), timeZone).start;
        const next = dayBounds(addLocalDays(centre, days + 1), timeZone).start;
        // Enough once no start of a day not looked at yet can be closer.
        if (best && away(best) < Math.min(away(first), away(next))) return best;
      }
      if (best) return best;
    }
    return null;
  }

  /**
   * What to offer when a change of a booking is refused because the time is taken. A running booking keeps its start, so
   * for it this is the latest end it can have; any other one moves to the closest free start.
   */
  async nearestChange(
    actor: ReservationActor,
    booking: ReservationRow,
    wanted: { start: Date; durationMinutes: number },
  ): Promise<{ startTime: Date; durationMinutes: number } | null> {
    const { id: reservationId, resourceId, startTime } = booking;
    const { start, durationMinutes } = wanted;
    if (isRunning(booking, this.clock())) {
      const day = localDateOf(startTime, await this.globalSettings.getTimezone());
      const { longestMinutes } = await this.day(actor, resourceId, { day, durationMinutes, reservationId });
      return longestMinutes ? { startTime, durationMinutes: longestMinutes } : null;
    }
    const nearest = await this.nearest(actor, resourceId, { start, durationMinutes, reservationId });
    return nearest && { startTime: nearest, durationMinutes };
  }

  /** Reads the rules once per request. Throws like an unknown booking when the caller may not change `reservationId`. */
  private async subject(actor: ReservationActor, resourceId: number, reservationId?: number): Promise<Subject> {
    const old =
      reservationId === undefined ? undefined : (await this.reservations.getForActor(actor, reservationId)).reservation;
    if (old && old.resourceId !== resourceId) {
      throw new ReservationError('RESERVATION_NOT_FOUND', 'Reservation not found');
    }
    const [settings, timeZone, sessionLimit] = await Promise.all([
      this.settings.get(resourceId),
      this.globalSettings.getTimezone(),
      this.directory.getSessionLimit(resourceId),
    ]);
    const holderId = old?.userId ?? actor.userId;
    return { settings, timeZone, now: this.clock(), holderId, isHolder: holderId === actor.userId, sessionLimit, old };
  }

  private async planner(subject: Subject, first: LocalDate, last: LocalDate): Promise<Planner> {
    const { settings, timeZone, now, holderId, sessionLimit, old } = subject;
    const { resourceId } = settings;
    const from = new Date(dayBounds(first, timeZone).start.getTime() - MARGIN_MS);
    const to = new Date(dayBounds(last, timeZone).end.getTime() + MARGIN_MS);
    const [occupants, maintenance] = await Promise.all([
      this.occupancy.find({ resourceId, from, to, now, except: old?.id }),
      this.context.resourceAccess.getMaintenanceWindows(resourceId, from, to),
    ]);
    return new Planner({
      settings,
      timeZone,
      now,
      userId: holderId,
      sessionLimit,
      occupants,
      maintenance,
      from,
      to,
      old: old && { ...timesOf(old), running: isRunning(old, now) },
      needsDecision: needsDecision(subject),
    });
  }
}

const timesOf = ({ startTime, endTime, bufferBeforeMinutes, bufferAfterMinutes }: ReservationRow) => ({
  startTime,
  endTime,
  bufferBeforeMinutes,
  bufferAfterMinutes,
});

const earliestFirst = (windows: MaintenanceWindow[]): MaintenanceWindow[] =>
  windows
    .map(({ startTime, endTime }) => ({ startTime, endTime }))
    .sort((a, b) => a.startTime.getTime() - b.startTime.getTime());

const lastDayOf = ({ now, settings, timeZone }: Subject): LocalDate => lastBookableDay(settings, now, timeZone);

/** Whether a manager decides on what is booked or changed here (`ReservationService.create`, `ReservationChangeService`). */
const needsDecision = ({ old, settings, isHolder }: Subject): boolean =>
  old?.status === 'pending' || (settings.approvalRequired && isHolder);

function endDayOf(subject: Subject, query: PlannedDayQuery): LocalDate {
  const { old, settings, timeZone } = subject;
  if (!old) return query.day;
  const minutes = Math.min(query.durationMinutes, durationBounds(settings).max);
  return localDateOf(new Date(old.startTime.getTime() + minutes * 60_000 - 1), timeZone);
}
