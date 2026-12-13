import type { PluginTransactionScope } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import type { ChangeRequestRow } from '../storage/change-request-table';
import type { ReservationRow } from '../storage/reservation-table';
import type { CapacityBooking } from './capacity';
import { ChangeRequestStore } from './change-request.store';
import { MAX_BUFFER_MINUTES, ReservationStore } from './reservation.store';
import { type BlockedSpan, blockedSpan, spansOverlap } from './rules';

/** Something that takes a slot: a pending or confirmed booking, or a part of a requested new time. */
export interface Occupant extends CapacityBooking {
  /** Set for the part of a requested new time that the booking's current time does not cover. */
  changeRequestId?: number;
}

/** Requested times give way first when a machine loses slots. */
const LAST_CREATED = new Date(8_640_000_000_000_000);

/**
 * What an open change request takes on top of its booking: the requested span minus the booking's own. So old and new
 * time are both taken for others, and where they overlap the booking still counts once.
 */
export function requestedParts(booking: CapacityBooking, request: ChangeRequestRow): Occupant[] {
  const old = blockedSpan(booking);
  const wanted = blockedSpan(request);
  const parts: BlockedSpan[] = [
    { start: wanted.start, end: old.start < wanted.end ? old.start : wanted.end },
    { start: old.end > wanted.start ? old.end : wanted.start, end: wanted.end },
  ];
  // Without any overlap both parts cover the whole requested span: one of them is enough.
  const distinct = spansOverlap(old, wanted) ? parts : [wanted];
  return distinct
    .filter((part) => part.start < part.end)
    .map((part) => ({
      id: booking.id,
      userId: booking.userId,
      startTime: part.start,
      endTime: part.end,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 0,
      createdAt: LAST_CREATED,
      changeRequestId: request.id,
    }));
}

/** Everything that takes slots of a resource. The one place that knows about open change requests. */
@Injectable()
export class OccupancyService {
  constructor(
    @Inject(ReservationStore) private readonly store: ReservationStore,
    @Inject(ChangeRequestStore) private readonly requests: ChangeRequestStore,
  ) {}

  /**
   * Occupants whose blocked span (with buffers) overlaps [from, to); `to` null = no end. `except` leaves out a booking
   * and its request: the one that is being changed. Pass the booking transaction's `scope` when the answer decides a
   * write.
   */
  async find(args: {
    resourceId: number;
    from: Date;
    to: Date | null;
    now: Date;
    except?: number;
    scope?: PluginTransactionScope;
  }): Promise<Occupant[]> {
    const margin = MAX_BUFFER_MINUTES * 60_000;
    const from = new Date(args.from.getTime() - margin);
    const to = args.to && new Date(args.to.getTime() + margin);
    const bookings = await this.store.findLiveOverlapping(args.resourceId, from, to, args.scope);
    const open = await this.requests.findOpenOverlapping(args.resourceId, from, to, args.now, args.scope);
    const byId = new Map<number, ReservationRow>(bookings.map((booking) => [booking.id, booking]));
    const missing = open.map((request) => request.reservationId).filter((id) => !byId.has(id));
    for (const booking of await this.store.findLiveByIds(missing, args.scope)) byId.set(booking.id, booking);
    const parts = open.flatMap((request) => {
      const booking = byId.get(request.reservationId);
      return booking ? requestedParts(booking, request) : [];
    });
    return [...bookings, ...parts].filter((occupant) => {
      if (occupant.id === args.except) return false;
      const span = blockedSpan(occupant);
      return span.end > args.from && (!args.to || span.start < args.to);
    });
  }
}
