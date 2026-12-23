import {
  READER_UI_BACK_ACTION,
  type ReaderSlotContribution,
  type ReaderUiActionContext,
  type ReaderUiActionResult,
  type ReaderUiContext,
  type ReaderUiScreen,
  supportsReaderScreens,
} from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import type { DayPlan, PlannedDayQuery } from '../booking-options/day-plan';
import { BookingOptionsService } from '../booking-options/booking-options.service';
import { defaultDuration, durationBounds, nearestDuration } from '../booking-options/durations';
import { lastBookableDay } from '../booking-options/planner';
import { Clock, RESERVATION_CLOCK } from '../constants';
import { VisibilityService } from '../ical/visibility.service';
import { formatTime } from '../notifications/format';
import { AccessService } from '../reservations/access.service';
import { ReservationChangeService } from '../reservations/change.service';
import { ChangeRequestStore } from '../reservations/change-request.store';
import { DirectoryService } from '../reservations/directory.service';
import { ReservationError, type ReservationErrorCode, isTaken } from '../reservations/errors';
import { ReservationQueryService } from '../reservations/reservation-query.service';
import { ReservationService } from '../reservations/reservation.service';
import { ReservationStore } from '../reservations/reservation.store';
import { isRunning } from '../reservations/running';
import { GlobalSettingsService } from '../settings/global-settings.service';
import { ResourceSettingsService } from '../settings/resource-settings.service';
import type { ResourceSettings } from '../settings/settings.model';
import type { ReservationRow } from '../storage/reservation-table';
import { compareLocalDates, localDateOf, localMinutesOfDay } from '../time/zone';
import { takesDetailsTexts } from '../reader-ui/details-texts';
import { actionsSlot } from './actions-slot';
import {
  type ConfirmKind,
  LIST_PAGE,
  type Outcome,
  type OwnBooking,
  bookingScreen,
  confirmScreen,
  listScreen,
  resultScreen,
} from './booking-screens';
import { calendarScreen, monthsScreen } from './calendar-screens';
import type { FlowContext } from './flow-context';
import { dayText, durationText, minutesBetween, plusMinutes } from './format';
import { type FlowState, dayNumber, dayOfNumber, fromMinutes, monthNumber, toMinutes } from './state';
import { offersOf, suggestionsScreen, withPick } from './suggestions-screen';
import { screenTexts as t } from './texts';
import { chosenOf, reviewScreen } from './review-screen';
import { type ChangeBase, type ChangedBooking, approvalNeeded, timeScreen } from './time-screen';

/** The time itself does not work (anymore); another one may. */
const TIME_CODES: readonly ReservationErrorCode[] = [
  'IN_THE_PAST',
  'LEAD_TIME_TOO_SHORT',
  'BEYOND_MAX_ADVANCE',
  'OUTSIDE_BOOKABLE_HOURS',
  'OFF_TIME_STEP',
];
const DURATION_CODES: readonly ReservationErrorCode[] = ['DURATION_TOO_SHORT', 'DURATION_TOO_LONG'];
const GONE_CODES: readonly ReservationErrorCode[] = [
  'RESERVATION_NOT_FOUND',
  'NOT_CANCELLABLE',
  'NOT_ACTIVE',
  'NOT_CHANGEABLE',
  'ALREADY_STARTED',
  'ALREADY_FINISHED',
  'CHANGED_MEANWHILE',
  'NO_OPEN_CHANGE',
];

/** The month a screen with a chosen day belongs to. */
const monthOf = (state: FlowState): number | undefined =>
  state.day === undefined ? undefined : Math.floor(state.day / 100);

const hasCode = (error: unknown, codes: readonly ReservationErrorCode[]): error is ReservationError =>
  error instanceof ReservationError && codes.includes(error.code);

const isTimeProblem = (error: unknown): error is ReservationError => isTaken(error) || hasCode(error, TIME_CODES);

/** One tap with everything it needs. */
interface Tap {
  ctx: FlowContext;
  state: FlowState;
  actionId: string;
  value: number;
}

type Answer = ReaderUiScreen | ReaderUiActionResult;

const CLOSE: ReaderUiActionResult = { close: true };

/**
 * Booking at a reader: the buttons on the resource page and the screens behind them. Every tap is answered from the
 * current data with the same services as the web, as the signed-in person, so rules, rights, approval and notices are
 * the same. The host has checked that the tap is new and belongs to the open screen; whose booking it is about is
 * checked here each time.
 */
@Injectable()
export class BookingFlowService {
  constructor(
    @Inject(BookingOptionsService) private readonly options: BookingOptionsService,
    @Inject(ReservationService) private readonly reservations: ReservationService,
    @Inject(ReservationChangeService) private readonly changes: ReservationChangeService,
    @Inject(ReservationQueryService) private readonly queries: ReservationQueryService,
    @Inject(ReservationStore) private readonly store: ReservationStore,
    @Inject(ChangeRequestStore) private readonly changeRequests: ChangeRequestStore,
    @Inject(ResourceSettingsService) private readonly settings: ResourceSettingsService,
    @Inject(GlobalSettingsService) private readonly globalSettings: GlobalSettingsService,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(VisibilityService) private readonly visibility: VisibilityService,
    @Inject(DirectoryService) private readonly directory: DirectoryService,
    @Inject(RESERVATION_CLOCK) private readonly clock: Clock,
  ) {}

  /** Reserve and "Your bookings" on the resource page: only for a signed-in person on a reader that can show screens. */
  async getActions(reader: ReaderUiContext): Promise<ReaderSlotContribution | null> {
    const { userId, resourceId } = reader;
    if (userId === undefined || !supportsReaderScreens(reader.capabilities)) return null;
    await this.settings.whenReady();
    const ctx = await this.contextFor({ userId, resourceId, language: reader.language });
    const [mayReserve, bookings] = await Promise.all([this.mayReserve(ctx), this.ownBookings(ctx)]);
    return actionsSlot(ctx, { mayReserve, bookings, tiles: takesDetailsTexts(reader.capabilities) });
  }

  refresh(resourceId: number): void {
    this.reservations.invalidateViews(resourceId, { startBlocked: false });
  }

  async onAction(action: ReaderUiActionContext): Promise<ReaderUiActionResult> {
    const ctx = await this.contextFor(action);
    const tap: Tap = {
      ctx,
      state: (action.screen?.state ?? {}) as FlowState,
      actionId: action.actionId,
      value: action.value ?? 0,
    };
    try {
      const answer = await this.answer(tap, action.screen?.key);
      return 'key' in answer ? { screen: answer } : answer;
    } catch (error) {
      const notice = noticeOf(error, ctx);
      if (!notice) throw error;
      return { close: true, notice: { text: notice, tone: 'warning' } };
    }
  }

  private answer(tap: Tap, screen: string | undefined): Promise<Answer> | Answer {
    switch (screen) {
      case undefined:
        return this.onResourcePage(tap);
      case 'suggestions':
        return this.onSuggestions(tap);
      case 'time':
        return this.onTime(tap);
      case 'review':
        return this.onReview(tap);
      case 'calendar':
        return this.onCalendar(tap);
      case 'months':
        return this.onMonths(tap);
      case 'list':
        return this.onList(tap);
      case 'booking':
        return this.onBooking(tap);
      case 'cancel':
      case 'end':
      case 'withdraw':
        return this.onConfirm(tap, screen);
      case 'result':
        return tap.actionId === 'change' ? this.openChange(tap.ctx, { booking: tap.state.booking }) : CLOSE;
      default:
        return CLOSE;
    }
  }

  // ------------------------------------------------------------- screens

  private onResourcePage({ ctx, actionId, value }: Tap): Promise<Answer> | Answer {
    if (actionId === 'reserve') return this.openDayStep(ctx);
    if (actionId === 'booking') return this.openBooking(ctx, { booking: value });
    if (actionId === 'bookings') return this.openList(ctx, 0);
    return CLOSE;
  }

  private async onSuggestions({ ctx, state, actionId, value }: Tap): Promise<Answer> {
    if (actionId === READER_UI_BACK_ACTION) return this.openCalendar(ctx, { ...state, month: monthOf(state) });
    if (actionId === 'duration') return this.openSuggestions(ctx, state, value);
    if (actionId === 'offer') return withPick(ctx, state, value) ?? this.openSuggestions(ctx, state);
    const chosen = state.offers?.[state.pick ?? 0];
    if (!chosen) return this.openSuggestions(ctx, state);
    if (actionId === 'reserve') return this.openReview(ctx, this.withStart(ctx, state, chosen.start), 'suggestions');
    return this.openTime(ctx, this.withStart(ctx, { minutes: state.minutes }, chosen.start));
  }

  private onTime({ ctx, state, actionId, value }: Tap): Promise<Answer> | Answer {
    switch (actionId) {
      case READER_UI_BACK_ACTION:
        return state.booking === undefined ? this.openSuggestions(ctx, state) : this.openBooking(ctx, state);
      case 'day':
      case 'today':
        return this.openTime(ctx, { ...state, day: value, start: undefined });
      case 'start':
        return this.openTime(ctx, this.withStart(ctx, state, value));
      case 'duration':
        return this.openTime(ctx, { ...state, minutes: value });
      case 'bar':
        return this.onBar(ctx, state, value);
      case 'calendar':
        return this.openCalendar(ctx, { ...state, pickDay: false, month: monthOf(state) });
      case 'reserve':
      case 'save':
        return this.openReview(ctx, state, 'time');
      default:
        return CLOSE;
    }
  }

  private onReview({ ctx, state, actionId }: Tap): Promise<Answer> | Answer {
    const chosen = chosenOf(state);
    if (actionId === 'confirm') return state.booking === undefined ? this.reserve(ctx, chosen) : this.save(ctx, chosen);
    if (state.from !== 'suggestions') return this.openTime(ctx, chosen);
    return withPick(ctx, offersOf(state), state.pick ?? 0) ?? this.openSuggestions(ctx, chosen);
  }

  private onCalendar({ ctx, state, actionId, value }: Tap): Promise<Answer> | Answer {
    switch (actionId) {
      case 'month':
      case 'today':
        return this.openCalendar(ctx, { ...state, month: value });
      case 'months':
        return this.openMonths(ctx, state);
      case 'day': {
        const chosen = { ...state, day: (state.month ?? 0) * 100 + value, start: undefined };
        return state.pickDay ? this.openSuggestions(ctx, chosen) : this.openTime(ctx, chosen);
      }
      default:
        // The day step is the first screen of a booking: back closes it.
        return state.pickDay ? CLOSE : this.openTime(ctx, state);
    }
  }

  private onMonths({ ctx, state, actionId, value }: Tap): Promise<Answer> {
    if (actionId === 'year') return this.openMonths(ctx, { ...state, month: value });
    if (actionId === 'month' || actionId === 'today') return this.openCalendar(ctx, { ...state, month: value });
    return this.openCalendar(ctx, state);
  }

  private onList({ ctx, state, actionId, value }: Tap): Promise<Answer> | Answer {
    const offset = state.list ?? 0;
    if (actionId === 'booking') return this.openBooking(ctx, { booking: value, list: offset });
    if (actionId === 'page') return this.openList(ctx, value);
    if (actionId === 'reserve') return this.openDayStep(ctx);
    return offset > 0 ? this.openList(ctx, offset - LIST_PAGE) : CLOSE;
  }

  private async onBooking({ ctx, state, actionId }: Tap): Promise<Answer> {
    switch (actionId) {
      case 'change':
        return this.openChange(ctx, state);
      case 'cancel':
      case 'end':
      case 'withdraw':
        return confirmScreen(ctx, state, await this.ownBooking(ctx, state.booking), actionId);
      default:
        return this.openList(ctx, state.list ?? 0);
    }
  }

  private async onConfirm({ ctx, state, actionId }: Tap, kind: ConfirmKind): Promise<Answer> {
    if (actionId !== 'confirm') return this.openBooking(ctx, state);
    const { booking } = await this.ownBooking(ctx, state.booking);
    if (kind === 'withdraw') {
      await this.changes.withdraw(ctx.actor, booking.id, state.change);
      return this.openBooking(ctx, state);
    }
    const cancelled = kind === 'cancel';
    const closed = cancelled
      ? await this.reservations.cancel(ctx.actor, booking.id, null, state.seen)
      : await this.reservations.endEarly(ctx.actor, booking.id, state.seen);
    return resultScreen(ctx, { booking: closed, request: null }, cancelled ? 'cancelled' : 'ended', NO_CHECK_IN);
  }

  // ------------------------------------------------------------- opening

  /** First step of a booking: the calendar, to choose the day. */
  private async openDayStep(ctx: FlowContext, minutes?: number): Promise<Answer> {
    if (!(await this.visibility.canSee(ctx.actor, ctx.resourceId))) throw notAllowed();
    const { allowed, reason } = await this.canBook(ctx);
    // Said before a day is chosen, together with the bookings that could make room.
    if (!allowed && reason === 'USER_BOOKING_LIMIT') return this.openList(ctx, 0);
    if (!allowed) throw new ReservationError(reason ?? 'NOT_ALLOWED_TO_BOOK', 'Booking is not possible');
    const settings = await this.settings.get(ctx.resourceId);
    const wanted = minutes === undefined ? defaultDuration(settings) : nearestDuration(settings, minutes);
    return this.openCalendar(ctx, { minutes: wanted, pickDay: true });
  }

  /** Second step: the free times of the chosen day. */
  private async openSuggestions(ctx: FlowContext, state: FlowState, minutes = state.minutes): Promise<Answer> {
    if (state.day === undefined) return this.openDayStep(ctx, minutes);
    if (!(await this.visibility.canSee(ctx.actor, ctx.resourceId))) throw notAllowed();
    const day = dayOfNumber(state.day);
    const options = await this.options.options(ctx.actor, ctx.resourceId, minutes, day);
    const { allowed, reason } = options.canBook;
    if (allowed) return suggestionsScreen(ctx, options, day);
    if (reason === 'USER_BOOKING_LIMIT') return this.openList(ctx, 0);
    throw new ReservationError(reason ?? 'NOT_ALLOWED_TO_BOOK', 'Booking is not possible');
  }

  private async openTime(ctx: FlowContext, state: FlowState, notice?: string): Promise<Answer> {
    const old = state.booking === undefined ? undefined : await this.changedBooking(ctx, state.booking);
    const [plan, { approvalRequired }] = await Promise.all([
      this.options.day(ctx.actor, ctx.resourceId, queryOf(state)),
      this.settings.get(ctx.resourceId),
    ]);
    return timeScreen(ctx, state, plan, { old, notice, approvalRequired });
  }

  /** What the chosen time leads to, before it is booked or changed. */
  private async openReview(ctx: FlowContext, state: FlowState, from: NonNullable<FlowState['from']>): Promise<Answer> {
    const { start, minutes } = state;
    if (start === undefined || !minutes) return this.openTime(ctx, state);
    const startTime = fromMinutes(start);
    const chosen = { start: startTime, end: plusMinutes(startTime, minutes) };
    const [own, { approvalRequired }] = await Promise.all([
      state.booking === undefined ? undefined : this.ownBooking(ctx, state.booking),
      this.settings.get(ctx.resourceId),
    ]);
    const old = own && { ...changeBaseOf(own.booking, approvalRequired), pending: own.booking.status === 'pending' };
    // What is over is no reason to warn: a running booking only adds time from now on.
    const ahead = new Date(Math.max(startTime.getTime(), ctx.clock.now.getTime()));
    return reviewScreen(ctx, state, from, {
      ...chosen,
      old,
      needsApproval: approvalNeeded(old, approvalRequired, chosen),
      maintenance: await this.options.maintenanceOver(ctx.resourceId, ahead, chosen.end),
    });
  }

  /** The time screen for an existing booking, at its time or at the one that was asked for last. */
  private async openChange(ctx: FlowContext, state: FlowState): Promise<Answer> {
    const { booking, request } = await this.ownBooking(ctx, state.booking);
    const { startTime, endTime } = request ?? booking;
    const minutes = minutesBetween(startTime, endTime);
    return this.openTime(
      ctx,
      this.withStart(
        ctx,
        { booking: booking.id, seen: booking.changeCount, list: state.list, minutes },
        toMinutes(startTime),
      ),
    );
  }

  private async openCalendar(ctx: FlowContext, state: FlowState): Promise<Answer> {
    const month = state.month ?? monthNumber(localDateOf(ctx.clock.now, ctx.clock.timeZone));
    const plan = await this.options.month(ctx.actor, ctx.resourceId, {
      year: Math.floor(month / 100),
      month: month % 100,
      durationMinutes: state.minutes ?? 0,
      reservationId: state.booking,
    });
    return calendarScreen(ctx, { ...state, month }, plan);
  }

  private async openMonths(ctx: FlowContext, state: FlowState): Promise<Answer> {
    const { now, timeZone } = ctx.clock;
    const { maxAdvanceDays } = await this.settings.get(ctx.resourceId);
    const lastDay = lastBookableDay({ maxAdvanceDays }, now, timeZone);
    return monthsScreen(ctx, state, { today: localDateOf(now, timeZone), lastDay });
  }

  private async openList(ctx: FlowContext, offset: number): Promise<Answer> {
    const [bookings, { allowed, reason }, visible] = await Promise.all([
      this.ownBookings(ctx),
      this.canBook(ctx),
      this.visibility.canSee(ctx.actor, ctx.resourceId),
    ]);
    const more = reason === 'USER_BOOKING_LIMIT' ? 'limit' : allowed && visible ? 'allowed' : 'no';
    return listScreen(ctx, bookings, offset, more);
  }

  private async openBooking(ctx: FlowContext, state: FlowState): Promise<Answer> {
    const [own, settings, visible] = await Promise.all([
      this.ownBooking(ctx, state.booking),
      this.settings.get(ctx.resourceId),
      this.visibility.canSee(ctx.actor, ctx.resourceId),
    ]);
    // Without the right to book the time can still be shortened, see `changedBooking`.
    return bookingScreen(ctx, state, own, settings, settings.enabled && visible);
  }

  // ------------------------------------------------------------- choosing

  private withStart({ clock }: FlowContext, state: FlowState, start: number): FlowState {
    const at = fromMinutes(start);
    const day = dayNumber(localDateOf(at, clock.timeZone));
    return { ...state, start, day, near: localMinutesOfDay(at, clock.timeZone) };
  }

  /**
   * A tap on the bar, or where a slide along it ended, puts the middle of the booking there: the free start closest to
   * that, as on the web. A running booking keeps its start, so there it chooses the end.
   */
  private async onBar(ctx: FlowContext, state: FlowState, minute: number): Promise<Answer> {
    const tapped = (state.bar ?? 0) + minute;
    const old = state.booking === undefined ? undefined : await this.changedBooking(ctx, state.booking);
    if (!old?.running) {
      const middle = Math.round((state.minutes ?? 0) / 2);
      const next = await this.openTime(ctx, { ...state, start: tapped - middle });
      if (!('key' in next)) return next;
      // Other days keep the time closest to the start that was really chosen.
      const { start } = next.state as FlowState;
      return { ...next, state: start === undefined ? next.state : this.withStart(ctx, next.state as FlowState, start) };
    }
    const start = toMinutes(old.startTime);
    const { timeStepMinutes: step } = await this.settings.get(ctx.resourceId);
    const soonest = Math.floor((toMinutes(ctx.clock.now) - start) / step + 1) * step;
    const wanted = Math.max(soonest, Math.round((tapped - start) / step) * step);
    const plan = await this.options.day(ctx.actor, ctx.resourceId, queryOf({ ...state, minutes: wanted }));
    if (plan.starts.length > 0) return timeScreen(ctx, state, plan, { old });
    return this.openTime(ctx, { ...state, minutes: plan.longestMinutes ?? wanted });
  }

  // ------------------------------------------------------------- booking

  private async reserve(ctx: FlowContext, state: FlowState): Promise<Answer> {
    const { start, minutes } = state;
    if (start === undefined || !minutes) return this.openSuggestions(ctx, state);
    const startTime = fromMinutes(start);
    try {
      const { resourceId } = ctx;
      const booking = await this.reservations.create(ctx.actor, {
        resourceId,
        startTime,
        endTime: plusMinutes(startTime, minutes),
      });
      return await this.result(ctx, booking.id, 'reserved');
    } catch (error) {
      if (error instanceof ReservationError && error.code === 'USER_BOOKING_LIMIT') return this.openList(ctx, 0);
      return this.offerNearest(ctx, state, error);
    }
  }

  private async save(ctx: FlowContext, state: FlowState): Promise<Answer> {
    const { start, minutes, seen: changeCount } = state;
    const { booking } = await this.ownBooking(ctx, state.booking);
    if (start === undefined || !minutes) return this.openTime(ctx, state);
    const startTime = fromMinutes(start);
    try {
      const endTime = plusMinutes(startTime, minutes);
      await this.changes.change(ctx.actor, booking.id, { startTime, endTime, changeCount });
      return await this.result(ctx, booking.id, 'changed');
    } catch (error) {
      if (isRunning(booking, ctx.clock.now) && isTimeProblem(error)) return this.offerLatestEnd(ctx, state);
      return this.offerNearest(ctx, state, error);
    }
  }

  /** Somebody was faster, or the time passed: back to the time screen with the closest free time chosen. */
  private async offerNearest(ctx: FlowContext, state: FlowState, error: unknown): Promise<Answer> {
    const { clock } = ctx;
    if (hasCode(error, DURATION_CODES)) {
      const { min, max } = durationBounds(await this.settings.get(ctx.resourceId));
      return this.openTime(ctx, state, t.durationLimits(durationText(min, clock), durationText(max, clock), clock));
    }
    if (!isTimeProblem(error)) throw error;
    const wanted = fromMinutes(state.start ?? 0);
    const nearest = await this.options.nearest(ctx.actor, ctx.resourceId, {
      start: wanted,
      durationMinutes: state.minutes ?? 0,
      reservationId: state.booking,
    });
    const text = isTaken(error) ? t.justTaken : t.notPossible;
    const next = nearest && this.describeNext(ctx, wanted, nearest);
    const notice = text(formatTime(wanted, clock), next, clock);
    return this.openTime(ctx, nearest ? this.withStart(ctx, state, toMinutes(nearest)) : state, notice);
  }

  private describeNext({ clock }: FlowContext, wanted: Date, nearest: Date): string {
    const day = localDateOf(nearest, clock.timeZone);
    const time = formatTime(nearest, clock);
    return compareLocalDates(day, localDateOf(wanted, clock.timeZone)) === 0 ? time : `${dayText(day, clock)}, ${time}`;
  }

  private async offerLatestEnd(ctx: FlowContext, state: FlowState): Promise<Answer> {
    const plan: DayPlan = await this.options.day(ctx.actor, ctx.resourceId, queryOf(state));
    const { start, longestMinutes } = plan;
    const latest = start && longestMinutes ? formatTime(plusMinutes(start, longestMinutes), ctx.clock) : null;
    return this.openTime(ctx, { ...state, minutes: longestMinutes ?? state.minutes }, t.endTaken(latest, ctx.clock));
  }

  private async result(ctx: FlowContext, id: number, outcome: Outcome): Promise<Answer> {
    const [own, settings] = await Promise.all([this.ownBooking(ctx, id), this.settings.get(ctx.resourceId)]);
    return resultScreen(ctx, own, outcome, settings);
  }

  // ------------------------------------------------------------- data

  private async contextFor(reader: {
    userId: number;
    resourceId: number;
    language: FlowContext['clock']['lang'];
  }): Promise<FlowContext> {
    const { userId, resourceId, language } = reader;
    const [resource, timeZone] = await Promise.all([
      this.directory.getResource(resourceId),
      this.globalSettings.getTimezone(),
    ]);
    return {
      actor: { userId, authenticationMethod: 'session', viaReader: true },
      resourceId,
      resourceName: resource?.name ?? '',
      isDoor: resource?.isDoor ?? false,
      clock: { lang: language, timeZone, now: this.clock() },
    };
  }

  private async canBook({ actor, resourceId }: FlowContext, known?: ResourceSettings) {
    const settings = known ?? (await this.settings.get(resourceId));
    return this.queries.canBook(actor, resourceId, settings, await this.access.isManager(actor, resourceId));
  }

  /** Reserve stays when only the limit is in the way: the next screen explains it. */
  private async mayReserve(ctx: FlowContext): Promise<boolean> {
    // Asked for every resource of a reader on every sync: the cache answers for those without reservations.
    if (!this.settings.getCachedSettings(ctx.resourceId).enabled) return false;
    const settings = await this.settings.get(ctx.resourceId);
    if (!settings.enabled || !(await this.visibility.canSee(ctx.actor, ctx.resourceId))) return false;
    const { allowed, reason } = await this.canBook(ctx, settings);
    return allowed || reason === 'USER_BOOKING_LIMIT';
  }

  private async ownBookings({ actor, resourceId, clock }: FlowContext): Promise<OwnBooking[]> {
    const bookings = await this.store.findLiveForUser(actor.userId, resourceId, clock.now);
    const requests = await this.changeRequests.openByReservation(
      bookings.map(({ id }) => id),
      clock.now,
    );
    return bookings.map((booking) => ({ booking, request: requests.get(booking.id) ?? null }));
  }

  /** A live booking of the signed-in person on this resource; anything else is as good as not there. */
  private async ownBooking(ctx: FlowContext, id: number | undefined): Promise<OwnBooking> {
    const own = (await this.ownBookings(ctx)).find(({ booking }) => booking.id === id);
    if (!own) throw new ReservationError('RESERVATION_NOT_FOUND', 'Reservation not found');
    return own;
  }

  private async changedBooking(ctx: FlowContext, id: number): Promise<ChangedBooking> {
    const [{ booking, request }, settings, { allowed, reason }] = await Promise.all([
      this.ownBooking(ctx, id),
      this.settings.get(ctx.resourceId),
      this.canBook(ctx),
    ]);
    return {
      ...changeBaseOf(booking, settings.approvalRequired),
      running: isRunning(booking, ctx.clock.now),
      requested: request,
      onlyShorter: !allowed && reason !== 'USER_BOOKING_LIMIT',
    };
  }
}

const NO_CHECK_IN = { checkInEnabled: false, checkInGraceMinutes: 0, earlyCheckInMinutes: 0 };

const queryOf = ({ day, minutes = 0, start, near, booking }: FlowState): PlannedDayQuery => ({
  day: dayOfNumber(day ?? 0),
  durationMinutes: minutes,
  nearMinutes: near,
  ...(start !== undefined && { nearStart: fromMinutes(start) }),
  ...(booking !== undefined && { reservationId: booking }),
});

/** The booking a change starts from, as far as it decides on the approval. */
const changeBaseOf = (booking: ReservationRow, approvalRequired: boolean): ChangeBase => ({
  startTime: booking.startTime,
  endTime: booking.endTime,
  needsApproval: approvalRequired && booking.status === 'confirmed',
});

const notAllowed = () => new ReservationError('NOT_ALLOWED_TO_BOOK', 'You are not allowed to book this resource');

/** What the reader says when a step is not possible anymore; null for a failure the host should handle. */
function noticeOf(error: unknown, { clock }: FlowContext): string | null {
  if (!(error instanceof ReservationError)) return null;
  if (GONE_CODES.includes(error.code)) return t.changedMeanwhile(clock);
  if (error.code === 'RESERVATIONS_DISABLED') return t.disabled(clock);
  if (error.code === 'NOT_ALLOWED_TO_BOOK' || error.code === 'FORBIDDEN') return t.notAllowed(clock);
  return null;
}
