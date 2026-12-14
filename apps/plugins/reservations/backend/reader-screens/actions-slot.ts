import { READER_UI_SLOTS, type ReaderSlotContribution, type ReaderUiNode } from '@attraccess/plugins-backend-sdk';
import { nextLocalMidnight } from '../reader-ui/texts';
import { type OwnBooking, bookingButton } from './booking-screens';
import type { FlowContext } from './flow-context';
import { button, column, line } from './nodes';
import { screenTexts as t } from './texts';

/** Bookings shown on the resource page itself; the rest is behind "All … bookings". */
const SHOWN = 2;

/** One tile: own bookings stand behind it, with Reserve on their list. */
function tile({ clock }: FlowContext, mayReserve: boolean, own: number): ReaderUiNode[] {
  if (own === 0) return mayReserve ? [button('reserve', t.reserveButton(clock))] : [];
  const text = mayReserve ? t.reserveButton(clock) : t.yourBookings(clock);
  return [button('bookings', text, { caption: t.ownBookings(own, clock) })];
}

/** For a reader without tiles: Reserve, and the own bookings below it. */
function blocks(ctx: FlowContext, mayReserve: boolean, bookings: OwnBooking[]): ReaderUiNode[] {
  const { clock } = ctx;
  const nodes: ReaderUiNode[] = [];
  // Primary while the page has no Start button, otherwise secondary.
  if (mayReserve) nodes.push(button('reserve', t.reserveButton(clock), { variant: 'auto' }));
  if (bookings.length > 0) {
    nodes.push(line(t.yourBookings(clock), { style: 'small' }));
    nodes.push(...bookings.slice(0, SHOWN).map((own) => bookingButton(ctx, own)));
  }
  if (bookings.length > SHOWN) {
    nodes.push(button('bookings', t.allBookings(bookings.length, clock), { chevron: true }));
  }
  return nodes;
}

/** Reserve and the person's own bookings on the resource page; null when there is nothing to offer. */
export function actionsSlot(
  ctx: FlowContext,
  { mayReserve, bookings, tiles }: { mayReserve: boolean; bookings: OwnBooking[]; tiles: boolean },
): ReaderSlotContribution | null {
  const { clock } = ctx;
  const nodes = tiles ? tile(ctx, mayReserve, bookings.length) : blocks(ctx, mayReserve, bookings);
  if (nodes.length === 0) return null;
  const now = clock.now.getTime();
  const boundaries = [
    nextLocalMidnight(clock.now, clock.timeZone),
    ...bookings.flatMap(({ booking, request }) => [
      booking.startTime,
      booking.endTime,
      ...(request ? [request.expiresAt] : []),
    ]),
  ].map((date) => date.getTime());
  return {
    slotId: READER_UI_SLOTS.RESOURCE_DETAILS_ACTIONS,
    key: 'actions',
    tree: column(nodes),
    expiresAt: new Date(Math.min(...boundaries.filter((at) => at > now))),
  };
}
