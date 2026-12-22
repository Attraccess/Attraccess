import type { ReservationChangeDto, ReservationDto } from '../api/dto.response';
import type { ChangeRequestRow } from '../storage/change-request-table';
import type { ReservationRow } from '../storage/reservation-table';
import { isRunning } from './running';

export interface Viewer {
  userId: number;
  /** Whether the viewer manages the reservation's resource. */
  isManager: (resourceId: number) => boolean;
  /** Whether the viewer may see the resource. Asked only for their own bookings of resources they do not manage. */
  seesResource: (resourceId: number) => boolean;
  /** Whether core lets the viewer see who uses the resource; they then also see who holds a booking. */
  seesHolderName: (resourceId: number) => boolean;
}

const iso = (date: Date | null): string | null => (date ? date.toISOString() : null);

const presentChange = (change: ChangeRequestRow, full: boolean): ReservationChangeDto => ({
  id: change.id,
  startTime: change.startTime.toISOString(),
  endTime: change.endTime.toISOString(),
  requestedAt: full ? iso(change.createdAt) : null,
});

/** What only the holder and the managers of the resource get. */
const presentPrivate = (reservation: ReservationRow) => ({
  userId: reservation.userId,
  note: reservation.note,
  createdAt: iso(reservation.createdAt),
  endedEarlyAt: iso(reservation.endedEarlyAt),
  cancelledBy: reservation.cancelledBy,
  cancelReason: reservation.cancelReason,
  decidedBy: reservation.decidedBy,
  decisionReason: reservation.decisionReason,
  decidedAt: iso(reservation.decidedAt),
  checkedInAt: iso(reservation.checkedInAt),
});

const NOTHING_PRIVATE: { [K in keyof ReturnType<typeof presentPrivate>]: null } = {
  userId: null,
  note: null,
  createdAt: null,
  endedEarlyAt: null,
  cancelledBy: null,
  cancelReason: null,
  decidedBy: null,
  decisionReason: null,
  decidedAt: null,
  checkedInAt: null,
};

/** What the viewer may do with the booking right now. */
function presentActions(
  reservation: ReservationRow,
  { mine, manager, seesResource }: { mine: boolean; manager: boolean; seesResource: boolean },
  now: Date,
  enabled: boolean,
) {
  const pending = reservation.status === 'pending';
  const started = reservation.startTime.getTime() <= now.getTime();
  const open = (pending || reservation.status === 'confirmed') && reservation.endTime.getTime() > now.getTime();
  const running = open && !pending && started;
  const full = mine || manager;
  return {
    canCancel: full && open && !running,
    canEndEarly: full && running,
    canKeep: mine && open && !reservation.keptAt,
    // The 48 h reminder asked "still needed?" and the holder has not answered: the question stays until the start.
    awaitsConfirmation:
      mine && reservation.status === 'confirmed' && !!reservation.stillNeededSentAt && !reservation.keptAt && !started,
    canDecide: manager && pending && !started,
    // Free times are only shown of machines the person sees, so on a hidden one the booking cannot be changed.
    canChange: full && seesResource && open && enabled && !(pending && started),
    endOnly: isRunning(reservation, now),
  };
}

/**
 * Maps a reservation to its API shape. Note and decision/cancel details leave this function ONLY for the holder
 * and managers of the resource. The holder's NAME also goes to viewers who may see the current user's name of
 * the machine (core's usage attribution rule); everyone else gets times, buffers and the status. This is the
 * single redaction point for the API (iCal applies the same rules).
 */
export function presentReservation(
  reservation: ReservationRow,
  viewer: Viewer,
  context: {
    now: Date;
    resourceName: string | null;
    userName: string | null;
    /** The open change request. Its times go to everyone who sees the booking: they are taken as well. */
    change: ChangeRequestRow | null;
    /** Whether reservations are switched on for the resource. */
    enabled: boolean;
  },
): ReservationDto {
  const mine = reservation.userId === viewer.userId;
  const manager = viewer.isManager(reservation.resourceId);
  const full = mine || manager;
  const change = reservation.status === 'confirmed' ? context.change : null;
  return {
    id: reservation.id,
    resourceId: reservation.resourceId,
    resourceName: context.resourceName,
    startTime: reservation.startTime.toISOString(),
    endTime: reservation.endTime.toISOString(),
    bufferBeforeMinutes: reservation.bufferBeforeMinutes,
    bufferAfterMinutes: reservation.bufferAfterMinutes,
    status: reservation.status,
    mine,
    ...(full ? presentPrivate(reservation) : NOTHING_PRIVATE),
    userName: full || viewer.seesHolderName(reservation.resourceId) ? context.userName : null,
    ...presentActions(
      reservation,
      { mine, manager, seesResource: manager || viewer.seesResource(reservation.resourceId) },
      context.now,
      context.enabled,
    ),
    changeCount: reservation.changeCount,
    change: change && presentChange(change, full),
    canDecideChange: manager && change !== null,
    canWithdrawChange: mine && change !== null,
  };
}
