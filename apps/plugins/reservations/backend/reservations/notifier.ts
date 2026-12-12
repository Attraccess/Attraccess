import type { ChangeRequestRow } from '../storage/change-request-table';
import type { ReservationRow } from '../storage/reservation-table';

export interface TimeSpan {
  startTime: Date;
  endTime: Date;
}

/**
 * Event sink for reservation state changes. Called by ReservationService in the background AFTER the
 * change committed; failures are logged and never fail the request. Provided as `RESERVATION_NOTIFIER`
 * (ReservationNotifications in plugin.ts; a mock in the tests).
 */
export interface ReservationNotifier {
  /** A booking now waits for approval: notify the managers of the resource. */
  onPending(reservation: ReservationRow): Promise<void> | void;
  /** A booking became confirmed (directly on creation, or by approval when `viaApproval`). */
  onConfirmed(reservation: ReservationRow, context: { viaApproval: boolean }): Promise<void> | void;
  onRejected(reservation: ReservationRow): Promise<void> | void;
  /** `byUserId` is the holder or a manager; `byHolder` tells which. */
  onCancelled(reservation: ReservationRow, context: { byUserId: number; byHolder: boolean }): Promise<void> | void;
  /** Ended early by the holder or, when `byUserId` differs from the holder, by a manager. */
  onEndedEarly(reservation: ReservationRow, context: { byUserId: number }): Promise<void> | void;
  /**
   * Cancelled by the system: the plugin was disabled for the resource (reason `reservations disabled`) or the
   * machine lost slots (reason `machine capacity reduced`, `byUserId` null when no user changed the limit).
   */
  onRemoved(reservation: ReservationRow, context: { byUserId: number | null; reason: string }): Promise<void> | void;
  /**
   * The times of a booking changed: by the holder, by a manager (`byHolder` false), or because a manager approved the
   * holder's change request (`viaApproval`). Always tells the holder.
   */
  onChanged(
    reservation: ReservationRow,
    context: { previous: TimeSpan; byHolder: boolean; viaApproval?: boolean },
  ): Promise<void> | void;
  /** The holder asks for a new time: notify the managers. The booking keeps its time until they decide. */
  onChangeRequested(reservation: ReservationRow, change: ChangeRequestRow): Promise<void> | void;
  onChangeRejected(
    reservation: ReservationRow,
    change: ChangeRequestRow,
    context: { reason: string | null },
  ): Promise<void> | void;
  /**
   * Nobody decided in time (`expired`), the machine lost the slot for the requested time (`capacity`), or
   * reservations were switched off for the resource (`disabled`).
   */
  onChangeClosed(
    reservation: ReservationRow,
    change: ChangeRequestRow,
    context: { cause: 'expired' | 'capacity' | 'disabled' },
  ): Promise<void> | void;
}
