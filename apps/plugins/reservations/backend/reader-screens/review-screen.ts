import type { ReaderUiScreen } from '@attraccess/plugins-backend-sdk';
import type { MaintenanceWindow } from '../booking-options/planner';
import type { ReaderClock } from '../reader-ui/texts';
import { localDateOf } from '../time/zone';
import { type FlowContext, nameWithin } from './flow-context';
import { dayText, fullRange, timeRange } from './format';
import { maintenanceNote } from './maintenance-note';
import { button, column, line, panel, primary } from './nodes';
import { type FlowState, toMinutes } from './state';
import { submitLabel } from './submit-label';
import { type OffersState, offersOf } from './suggestions-screen';
import { screenTexts as t } from './texts';

interface Review {
  start: Date;
  end: Date;
  /** The booking that is changed, as it is now; undefined for a new booking. */
  old?: { startTime: Date; endTime: Date; pending: boolean };
  /** A manager has to decide on it. */
  needsApproval: boolean;
  /** The maintenance windows the time overlaps from now on, earliest first. */
  maintenance: MaintenanceWindow[];
}

/**
 * The last step before a booking is made or changed. It has the room to say what the time leads to: the approval a
 * manager has to give, and a maintenance the time overlaps (which never prevents the booking).
 */
export function reviewScreen(
  ctx: FlowContext,
  state: OffersState,
  from: NonNullable<FlowState['from']>,
  review: Review,
): ReaderUiScreen {
  const { clock } = ctx;
  const { start, end, old, needsApproval, maintenance } = review;
  const changing = !!old;
  const warning = maintenanceNote(maintenance, { start, end }, clock);
  const approval = approvalNote(review, clock);
  return {
    key: 'review',
    title: titleOf(changing, needsApproval)(clock),
    back: 'action',
    body: column(
      [
        panel('primary', [
          line(timeRange(start, end, clock), { style: 'large' }),
          line(`${dayText(localDateOf(start, clock.timeZone), clock)}, ${nameWithin(ctx, 60)}`),
        ]),
        ...(approval ? [panel('primary', [line(approval)])] : []),
        ...(warning ? [panel('warning', [line(warning)])] : []),
      ],
      16,
    ),
    actions: [
      button('back', t.back(clock), { grow: 1 }),
      primary('confirm', submitLabel(clock, { changing, needsApproval, start }), { grow: 2 }),
    ],
    state: {
      ...chosenOf({ ...state, start: toMinutes(start) }),
      from,
      // Back shows the same offers with the same one chosen, without a new search.
      ...(from === 'suggestions' && offersOf(state)),
    } satisfies OffersState,
  };
}

/**
 * Of the review's state what the booking and the time screen need; the host limits the state to a few kilobytes, and
 * the offers it keeps for the way back would only follow the time screen around.
 */
export const chosenOf = ({ minutes, day, start, near, bar, booking, seen, list }: FlowState): FlowState => ({
  minutes,
  day,
  start,
  near,
  bar,
  booking,
  seen,
  list,
});

const titleOf = (changing: boolean, needsApproval: boolean) => {
  if (changing) return needsApproval ? t.reviewRequestNewTitle : t.reviewSaveTitle;
  return needsApproval ? t.reviewRequestTitle : t.reviewReserveTitle;
};

/** What the manager's part is: an approval still to give, or one a pending booking keeps waiting for. */
function approvalNote({ old, needsApproval }: Review, clock: ReaderClock): string | null {
  if (!old) return needsApproval ? t.bookingNeedsApproval(clock) : null;
  if (needsApproval) return t.newTimeNeedsApproval(fullRange(old.startTime, old.endTime, clock), clock);
  return old.pending ? t.stillWaits(clock) : null;
}
