import type { ReaderUiNode, ReaderUiScreen } from '@attraccess/plugins-backend-sdk';
import { formatTime } from '../notifications/format';
import type { ResourceSettings } from '../settings/settings.model';
import type { ChangeRequestRow } from '../storage/change-request-table';
import { checkInDeadline, isRunning } from '../reservations/running';
import type { ReservationRow } from '../storage/reservation-table';
import { localDateOf } from '../time/zone';
import { type FlowContext, nameWithin } from './flow-context';
import { dayText, durationText, fullRange, minutesBetween, plusMinutes, timeRange } from './format';
import { button, column, line, panel, primary, row } from './nodes';
import type { FlowState } from './state';
import { reserveTitle } from './suggestions-screen';
import { screenTexts as t } from './texts';

/** Own bookings per page of the list, so that "More bookings" is in sight below them without scrolling. */
export const LIST_PAGE = 6;

type CheckInSettings = Pick<ResourceSettings, 'checkInEnabled' | 'checkInGraceMinutes' | 'earlyCheckInMinutes'>;

export interface OwnBooking {
  booking: ReservationRow;
  /** The requested new time a manager still has to decide. */
  request: ChangeRequestRow | null;
}

const isUnderway = (booking: ReservationRow, now: Date) =>
  booking.status === 'confirmed' && booking.startTime.getTime() <= now.getTime();

const bookingDay = (booking: ReservationRow, { clock }: FlowContext) =>
  dayText(localDateOf(booking.startTime, clock.timeZone), clock);

/** The end of the check-in time of a booking, or null when none is needed (anymore). */
function openCheckIn(booking: ReservationRow, settings: CheckInSettings, now: Date): Date | null {
  if (!settings.checkInEnabled || booking.checkedInAt || booking.status !== 'confirmed') return null;
  const deadline = checkInDeadline(booking, settings.checkInGraceMinutes);
  return deadline > now ? deadline : null;
}

/** One own booking with what can be done about it. */
export function bookingScreen(
  ctx: FlowContext,
  state: FlowState,
  own: OwnBooking,
  settings: CheckInSettings,
  mayChange: boolean,
): ReaderUiScreen {
  const { clock } = ctx;
  const { booking, request } = own;
  const underway = isUnderway(booking, clock.now);
  const minutes = minutesBetween(booking.startTime, booking.endTime);
  const badge: ReaderUiNode =
    booking.status === 'pending'
      ? { t: 'badge', text: t.waiting(clock), tone: 'warning' }
      : { t: 'badge', text: underway ? t.running(clock) : t.confirmed(clock), tone: underway ? 'primary' : 'success' };
  const hint = hintOf(ctx, booking, settings);
  const body: ReaderUiNode[] = [
    line(t.bookedPlace(nameWithin(ctx, 40), ctx.isDoor, clock), { style: 'small' }),
    line(timeRange(booking.startTime, booking.endTime, clock), { style: 'display' }),
    line(`${bookingDay(booking, ctx)} (${durationText(minutes, clock)})`, { style: 'large' }),
    badge,
  ];
  if (request) {
    body.push(panel('warning', [line(t.requestedTime(fullRange(request.startTime, request.endTime, clock), clock))]));
  } else if (hint) {
    body.push(line(hint, { style: 'small' }));
  }
  body.push({ t: 'spacer', fill: true });
  // Free times are only shown of a resource the person sees, with reservations on; cancelling always works.
  // After an early check-in the start is fixed too, although the booking has not begun.
  if (mayChange) {
    const endOnly = isRunning(booking, clock.now);
    body.push(primary('change', endOnly ? t.changeEnd(clock) : t.changeTime(clock)));
  }
  const stop = underway ? button('end', t.endNow(clock)) : button('cancel', t.cancelBooking(clock));
  return {
    key: 'booking',
    title: t.bookingTitle(clock),
    back: state.list === undefined ? 'close' : 'action',
    body: column(body),
    actions: request ? [button('withdraw', t.withdraw(clock)), stop] : [stop],
    state: { booking: booking.id, list: state.list } satisfies FlowState,
  };
}

function hintOf({ clock }: FlowContext, booking: ReservationRow, settings: CheckInSettings): string | null {
  if (booking.status === 'pending') return t.managerDecides(clock);
  if (booking.checkedInAt) return t.checkedInAt(formatTime(booking.checkedInAt, clock), clock);
  const deadline = openCheckIn(booking, settings, clock.now);
  if (!deadline) return null;
  const from = plusMinutes(booking.startTime, -settings.earlyCheckInMinutes);
  return t.checkInFrom(formatTime(from, clock), formatTime(deadline, clock), clock);
}

export type ConfirmKind = 'cancel' | 'end' | 'withdraw';

const QUESTIONS = {
  cancel: { title: t.cancelTitle, keep: t.keepBooking, confirm: t.confirmCancel },
  end: { title: t.endTitle, keep: t.keepBooking, confirm: t.confirmEnd },
  withdraw: { title: t.withdrawTitle, keep: t.keepRequest, confirm: t.withdraw },
} as const;

/** The question before a booking is cancelled, its rest is given away or a change request is taken back. */
export function confirmScreen(
  ctx: FlowContext,
  state: FlowState,
  { booking, request }: OwnBooking,
  kind: ConfirmKind,
): ReaderUiScreen {
  const { clock } = ctx;
  const { title, keep, confirm } = QUESTIONS[kind];
  const { startTime, endTime } = (kind === 'withdraw' && request) || booking;
  const body = {
    cancel: t.cancelBody,
    end: t.endBody,
    withdraw: () => t.withdrawBody(fullRange(booking.startTime, booking.endTime, clock), clock),
  }[kind];
  return {
    key: kind,
    title: title(clock),
    back: 'action',
    body: column(
      [
        panel('primary', [
          line(timeRange(startTime, endTime, clock), { style: 'large' }),
          line(`${dayText(localDateOf(startTime, clock.timeZone), clock)}, ${nameWithin(ctx, 60)}`),
        ]),
        line(body(clock)),
      ],
      16,
    ),
    actions: [button('keep', keep(clock)), button('confirm', confirm(clock), { variant: 'danger' })],
    state: {
      booking: booking.id,
      seen: booking.changeCount,
      change: request?.id,
      list: state.list,
    } satisfies FlowState,
  };
}

export type Outcome = 'reserved' | 'changed' | 'cancelled' | 'ended';

/** What came of it. A booking or change that has to be approved says so instead. */
export function resultScreen(
  ctx: FlowContext,
  { booking, request }: OwnBooking,
  outcome: Outcome,
  settings: CheckInSettings,
): ReaderUiScreen {
  const { clock } = ctx;
  const over = outcome === 'cancelled' || outcome === 'ended';
  const waiting = !over && (booking.status === 'pending' || request !== null);
  const shown = request ?? booking;
  const centered = { align: 'center' } as const;
  const headline = waiting ? t.waiting(clock) : OUTCOME_TEXTS[outcome](clock);
  const detail = over ? null : resultHint(ctx, { booking, request }, settings);
  const day = dayText(localDateOf(shown.startTime, clock.timeZone), clock);
  return {
    key: 'result',
    title: '',
    body: column([
      { t: 'icon', name: waiting ? 'clock' : 'ok', tone: waiting ? 'warning' : 'success', large: true },
      line(headline, { style: 'large', ...centered }),
      line(timeRange(shown.startTime, shown.endTime, clock), {
        style: 'display',
        ...centered,
        ...(over ? {} : { tone: 'primary' }),
      }),
      line(`${day}, ${nameWithin(ctx, 60)}`, centered),
      ...(detail ? [line(detail, { style: 'small', ...centered })] : []),
    ]),
    actions: over
      ? [primary('done', t.done(clock))]
      : [button('change', t.change(clock), { grow: 1 }), primary('done', t.done(clock), { grow: 2 })],
    state: { booking: booking.id } satisfies FlowState,
  };
}

const OUTCOME_TEXTS = {
  reserved: t.reserved,
  changed: t.newTimeSaved,
  cancelled: t.cancelled,
  ended: t.ended,
} as const;

function resultHint(ctx: FlowContext, { booking, request }: OwnBooking, settings: CheckInSettings): string | null {
  const { clock } = ctx;
  if (request) return t.oldTimeStays(fullRange(booking.startTime, booking.endTime, clock), clock);
  if (booking.status === 'pending') return t.managerDecides(clock);
  const deadline = openCheckIn(booking, settings, clock.now);
  return deadline && t.startBy(formatTime(deadline, clock), clock);
}

/** A booking as one line that opens it. */
export function bookingButton(ctx: FlowContext, { booking, request }: OwnBooking) {
  const { clock } = ctx;
  return button('booking', fullRange(booking.startTime, booking.endTime, clock), {
    value: booking.id,
    chevron: true,
    caption: isUnderway(booking, clock.now)
      ? t.running(clock)
      : booking.status === 'pending'
        ? t.waiting(clock)
        : request
          ? t.newTimeWaiting(clock)
          : undefined,
  });
}

/** Whether another booking is possible; `limit`: only the number of bookings is in the way. */
export type MoreBookings = 'allowed' | 'limit' | 'no';

/** All own bookings here, a page at a time, with the way to a new one or the reason why none is possible. */
export function listScreen(
  ctx: FlowContext,
  bookings: OwnBooking[],
  offset: number,
  more: MoreBookings,
): ReaderUiScreen {
  const limit = more === 'limit';
  const { clock, isDoor } = ctx;
  const first = offset < bookings.length ? offset : 0;
  const page = bookings.slice(first, first + LIST_PAGE);
  const body: ReaderUiNode[] = page.map((own) => bookingButton(ctx, own));
  if (limit && first === 0) {
    body.unshift(
      panel('warning', [
        line(t.limitTitle(bookings.length, clock), { style: 'large' }),
        line(t.limitBody(isDoor, clock)),
      ]),
    );
  }
  if (bookings.length === 0) body.push(line(t.noBookings(clock), { align: 'center' }));
  const next = first + LIST_PAGE;
  if (next < bookings.length) body.push(row([button('page', t.more(clock), { value: next })]));
  return {
    key: 'list',
    title: limit ? reserveTitle(ctx) : t.yourBookings(clock),
    back: first === 0 ? 'close' : 'action',
    body: column(body),
    // In the footer, so it is in sight however long the list is.
    ...(more === 'allowed' ? { actions: [primary('reserve', t.reserveAnother(clock))] } : {}),
    state: { list: first } satisfies FlowState,
  };
}
