import type { ReaderUiScreen } from '@attraccess/plugins-backend-sdk';
import type { MaintenanceWindow } from '../booking-options/planner';
import { formatTime } from '../notifications/format';
import { localDateOf } from '../time/zone';
import { type FlowContext, nameWithin } from './flow-context';
import { dayText, timeRange } from './format';
import { maintenanceNote } from './maintenance-note';
import { button, column, line, panel, primary } from './nodes';
import { type FlowState, toMinutes } from './state';
import { screenTexts as t } from './texts';

interface Review {
  start: Date;
  end: Date;
  /** The booking is one that is changed. */
  changing: boolean;
  /** A manager has to decide on it. */
  needsApproval: boolean;
  /** The day's maintenance windows, from which the ones the time overlaps are warned about. */
  maintenance: MaintenanceWindow[];
}

/**
 * The last step before a booking is made or changed. It has the room to say what the time leads to: the approval a
 * manager has to give, and a maintenance the time overlaps (which never prevents the booking).
 */
export function reviewScreen(
  ctx: FlowContext,
  state: FlowState,
  from: NonNullable<FlowState['from']>,
  review: Review,
): ReaderUiScreen {
  const { clock } = ctx;
  const { start, end, changing, needsApproval, maintenance } = review;
  const warning = maintenanceNote(maintenance, { start, end }, clock);
  const confirm = changing
    ? needsApproval
      ? t.requestNewTime(clock)
      : t.saveNewTime(clock)
    : (needsApproval ? t.requestAt : t.reserveAt)(formatTime(start, clock), clock);
  const title = changing ? t.confirmChangeTitle : needsApproval ? t.confirmRequestTitle : t.confirmTitle;
  return {
    key: 'review',
    title: title(clock),
    back: 'action',
    body: column(
      [
        panel('primary', [
          line(timeRange(start, end, clock), { style: 'large' }),
          line(`${dayText(localDateOf(start, clock.timeZone), clock)}, ${nameWithin(ctx, 60)}`),
        ]),
        ...(needsApproval ? [line(changing ? t.needsApproval(clock) : t.bookingNeedsApproval(clock))] : []),
        ...(warning ? [panel('warning', [line(warning)])] : []),
      ],
      16,
    ),
    actions: [button('back', t.back(clock), { grow: 1 }), primary('confirm', confirm, { grow: 2 })],
    // Only what the booking and the way back need: the host limits the state to a few kilobytes.
    state: {
      minutes: state.minutes,
      day: state.day,
      start: toMinutes(start),
      near: state.near,
      bar: state.bar,
      booking: state.booking,
      seen: state.seen,
      list: state.list,
      from,
    } satisfies FlowState,
  };
}
