import type { ReservationChangeDto, ReservationDto } from '../api/dto.response';
import type { ChangeRequestRow } from '../storage/change-request-table';
import type { ReservationRow } from '../storage/reservation-table';
import { isRunning } from './running';

export interface Viewer {
  userId: number;
  /** Whether the viewer manages the reservation's resource. */
  isManager: (resourceId: number) => boolean;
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
  const now = context.now.getTime();
  const live = reservation.status === 'pending' || reservation.status === 'confirmed';
  const future = reservation.endTime.getTime() > now;
  const started = reservation.startTime.getTime() <= now;
  const running = reservation.status === 'confirmed' && started && future;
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
    userId: full ? reservation.userId : null,
    userName: full || viewer.seesHolderName(reservation.resourceId) ? context.userName : null,
    note: full ? reservation.note : null,
    createdAt: full ? iso(reservation.createdAt) : null,
    endedEarlyAt: full ? iso(reservation.endedEarlyAt) : null,
    cancelledBy: full ? reservation.cancelledBy : null,
    cancelReason: full ? reservation.cancelReason : null,
    decidedBy: full ? reservation.decidedBy : null,
    decisionReason: full ? reservation.decisionReason : null,
    decidedAt: full ? iso(reservation.decidedAt) : null,
    checkedInAt: full ? iso(reservation.checkedInAt) : null,
    canCancel: full && live && future && !running,
    canEndEarly: full && running,
    canKeep: mine && live && future && !reservation.keptAt,
    canDecide: manager && reservation.status === 'pending' && !started,
    canChange: full && live && future && context.enabled && !(reservation.status === 'pending' && started),
    endOnly: isRunning(reservation, context.now),
    changeCount: reservation.changeCount,
    change: change && presentChange(change, full),
    canDecideChange: manager && change !== null,
    canWithdrawChange: mine && change !== null,
  };
}
