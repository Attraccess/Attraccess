import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { CAPACITY_REDUCED_REASON, Clock, PLUGIN_CONTEXT, RESERVATION_CLOCK, RESERVATION_NOTIFIER } from '../constants';
import type { ChangeRequestRow } from '../storage/change-request-table';
import { ReservationRow, ReservationStatus } from '../storage/reservation-table';
import { VisibilityService } from '../ical/visibility.service';
import { ResourceSettingsService } from '../settings/resource-settings.service';
import { GlobalSettingsService } from '../settings/global-settings.service';
import { AccessService } from './access.service';
import type { ReservationActor } from './actor';
import { ReservationAudit, auditSubjectOf, changeTimes } from './audit';
import { DirectoryService } from './directory.service';
import { ReservationError } from './errors';
import { KeyedMutex } from './mutex';
import type { ReservationNotifier } from './notifier';
import { ReservationStore, type TransitionGuards } from './reservation.store';
import { tablesOf } from '../storage';
import { selectExcessBookings } from './capacity';
import { ChangeRequestStore } from './change-request.store';
import { NoticeQueue } from './notice-queue';
import { type Occupant, OccupancyService } from './occupancy';
import { blockedSpan, checkBookingRules } from './rules';
import { SlotCheckService } from './slot-check.service';

export const MAX_TEXT_LENGTH = 500;
export const DISABLED_REASON = 'reservations disabled';

export interface CreateReservationInput {
  resourceId: number;
  startTime: Date;
  endTime: Date;
  note?: string | null;
}

/** A manager's answer to a booking request. */
export interface Decision {
  reason?: string | null;
  /** The version the manager looked at: refuses the decision when the request was changed since. */
  changeCount?: number;
}

/** Refuses an action on a booking that was changed since the caller saw it (`changeCount`). */
export function assertSeen(reservation: ReservationRow, changeCount: number | null | undefined): void {
  if (changeCount != null && changeCount !== reservation.changeCount) {
    throw new ReservationError('CHANGED_MEANWHILE', 'The booking was changed; please look at it again');
  }
}

export function cleanText(value: string | null | undefined): string | null {
  // Control characters (PostgreSQL refuses NUL) never belong in a note; tabs and line breaks stay.
  // eslint-disable-next-line no-control-regex
  const printable = (value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  const trimmed = printable.trim().slice(0, MAX_TEXT_LENGTH);
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Commands on reservations: create, cancel, end early, keep, approve/reject and scheduler transitions.
 *
 * Notifications are sent in the background after the change committed: a slow mail server never holds
 * up a request. Delivery errors are caught and logged; the notifier's persisted claims keep every
 * notice at most once.
 */
@Injectable()
export class ReservationService implements OnModuleDestroy {
  private readonly logger = new Logger('Reservations');
  private readonly mutex = new KeyedMutex();
  private readonly audit: ReservationAudit;
  /** Background notifications, shared with the change service. */
  readonly notices = new NoticeQueue(this.logger);

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(ReservationStore) private readonly store: ReservationStore,
    @Inject(ResourceSettingsService) private readonly settings: ResourceSettingsService,
    @Inject(GlobalSettingsService) private readonly globalSettings: GlobalSettingsService,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(DirectoryService) private readonly directory: DirectoryService,
    @Inject(VisibilityService) private readonly visibility: VisibilityService,
    @Inject(RESERVATION_NOTIFIER) private readonly notifier: ReservationNotifier,
    @Inject(RESERVATION_CLOCK) private readonly clock: Clock,
    @Inject(ChangeRequestStore) private readonly changeRequests: ChangeRequestStore,
    @Inject(OccupancyService) private readonly occupancy: OccupancyService,
    @Inject(SlotCheckService) private readonly slots: SlotCheckService,
  ) {
    this.audit = new ReservationAudit(context.audit, this.logger);
  }

  /**
   * Open resource pages ask the host again whether a start is blocked, and Attractap readers re-read the
   * reservation slots. Called after every change that can decide either answer; never throws (the page
   * also refreshes on its own and the slots expire at their next state boundary). Readers also list the person's
   * own pending bookings. `startBlocked: false` is for changes that cannot decide a start (keeping a booking, a
   * booking entering the reader horizon).
   */
  invalidateViews(resourceId: number, { startBlocked = true } = {}): void {
    const attempt = (what: string, invalidate: () => void) => {
      try {
        invalidate();
      } catch (error) {
        this.logger.debug(`${what} invalidation failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    };
    if (startBlocked) attempt('start-blocked', () => this.context.startBlocked.invalidate({ resourceId }));
    attempt('reader-ui', () => this.context.readerUi?.invalidate({ resourceId }));
  }

  /** Audit writer shared with the settings, feed, event and scheduler code (override_start, no_show, ...). */
  get auditLog(): ReservationAudit {
    return this.audit;
  }

  /** Lets background notifications finish (bounded) before the host closes the database. */
  onModuleDestroy(): Promise<void> {
    return this.notices.flushBounded();
  }

  /** Resolves once every background notification started so far has settled (tests). */
  flushNotifications(): Promise<void> {
    return this.notices.flush();
  }

  /**
   * Runs `work` under the per-resource lock that serialises booking creation. Settings changes that
   * disable reservations take it too, so a concurrent create either commits first (and is cancelled)
   * or sees `enabled: false`.
   */
  withResourceLock<T>(resourceId: number, work: () => Promise<T>): Promise<T> {
    return this.mutex.run(resourceId, work);
  }

  // ---------------------------------------------------------------- create

  /**
   * Creates a booking. Creation is serialised per resource (in-process mutex + one host transaction scope), so of N concurrent overlapping requests exactly one succeeds. Throws a typed
   * `ReservationError` (409 with `{ code, message }`) for every violated rule.
   */
  async create(actor: ReservationActor, input: CreateReservationInput): Promise<ReservationRow> {
    // A resource hidden from the actor is answered like an unknown one.
    if (!(await this.visibility.canSee(actor, input.resourceId))) {
      throw new ReservationError('RESOURCE_NOT_FOUND', 'Resource not found');
    }
    const created = await this.mutex.run(input.resourceId, async () => {
      const settings = await this.settings.get(input.resourceId);
      const canBook = await this.access.canBook(actor, input.resourceId, settings);
      if (!canBook.allowed && canBook.reason) {
        throw new ReservationError(
          canBook.reason,
          canBook.reason === 'RESERVATIONS_DISABLED'
            ? 'Reservations are disabled for this resource'
            : 'You are not allowed to book this resource',
        );
      }
      const now = this.clock();
      const timeZone = await this.globalSettings.getTimezone();
      const violation = checkBookingRules({
        settings,
        timeZone,
        start: input.startTime,
        end: input.endTime,
        now,
        needsDecision: settings.approvalRequired,
      });
      if (violation) throw violation;
      const span = blockedSpan({
        startTime: input.startTime,
        endTime: input.endTime,
        bufferBeforeMinutes: settings.bufferBeforeMinutes,
        bufferAfterMinutes: settings.bufferAfterMinutes,
      });
      await this.slots.assertNoMaintenance(input.resourceId, span);
      return this.context.persistence.transaction(async (scope) => {
        if (settings.maxActiveBookingsPerUser > 0) {
          const live = await this.store.countLiveForUser(scope, actor.userId, input.resourceId, now);
          if (live >= settings.maxActiveBookingsPerUser) {
            throw new ReservationError(
              'USER_BOOKING_LIMIT',
              `You can have at most ${settings.maxActiveBookingsPerUser} active bookings for this resource`,
            );
          }
        }
        await this.slots.assertFree(scope, { resourceId: input.resourceId, userId: actor.userId, span, now });
        return (await tablesOf(this.context).reservations.insert(
          {
            resourceId: input.resourceId,
            userId: actor.userId,
            startTime: input.startTime,
            endTime: input.endTime,
            bufferBeforeMinutes: settings.bufferBeforeMinutes,
            bufferAfterMinutes: settings.bufferAfterMinutes,
            status: settings.approvalRequired ? 'pending' : 'confirmed',
            note: cleanText(input.note),
            createdAt: now,
          },
          { scope },
        )) as ReservationRow;
      });
    });
    await this.audit.record(
      'created',
      actor,
      { type: 'reservation', id: created.id },
      {
        resourceId: created.resourceId,
        holderUserId: created.userId,
      },
    );
    if (created.status === 'pending') this.notices.send('onPending', () => this.notifier.onPending(created));
    else this.notices.send('onConfirmed', () => this.notifier.onConfirmed(created, { viaApproval: false }));
    this.invalidateViews(created.resourceId);
    return created;
  }

  // ----------------------------------------------------- holder / manager

  async load(id: number): Promise<ReservationRow> {
    const reservation = await this.store.findById(id);
    if (!reservation) throw new ReservationError('RESERVATION_NOT_FOUND', 'Reservation not found');
    return reservation;
  }

  /**
   * Whether the actor manages the resource and may see it: manager roles do not make a hidden machine visible.
   * `resources.update` holders see every machine.
   */
  private async managesVisible(actor: ReservationActor, resourceId: number): Promise<boolean> {
    if (!(await this.access.isManager(actor, resourceId))) return false;
    return (await this.access.hasUpdatePermission(actor)) || this.visibility.canSee(actor, resourceId);
  }

  /**
   * Loads a reservation for an actor: non-holders that do not manage the resource, or may not see it, get a 404. The
   * holder keeps their own booking, and its actions, on a machine that became hidden from them.
   */
  async getForActor(
    actor: ReservationActor,
    id: number,
  ): Promise<{ reservation: ReservationRow; isHolder: boolean; isManager: boolean }> {
    const reservation = await this.load(id);
    const isHolder = reservation.userId === actor.userId;
    const isManager = await this.managesVisible(actor, reservation.resourceId);
    if (!isHolder && !isManager) throw new ReservationError('RESERVATION_NOT_FOUND', 'Reservation not found');
    return { reservation, isHolder, isManager };
  }

  /** With `changeCount` (the version the caller saw) a booking changed since is refused, also by a concurrent change. */
  async cancel(
    actor: ReservationActor,
    id: number,
    reason?: string | null,
    changeCount?: number | null,
  ): Promise<ReservationRow> {
    const { reservation, isHolder, isManager } = await this.getForActor(actor, id);
    assertSeen(reservation, changeCount);
    const now = this.clock();
    const live = reservation.status === 'pending' || reservation.status === 'confirmed';
    if (!live || reservation.endTime.getTime() <= now.getTime()) {
      throw new ReservationError('NOT_CANCELLABLE', 'This reservation can no longer be cancelled');
    }
    if (reservation.status === 'confirmed' && reservation.startTime.getTime() <= now.getTime()) {
      throw new ReservationError('ALREADY_STARTED', 'The reservation is running; end it early instead');
    }
    const cleaned = cleanText(reason);
    const changed = await this.store.transition(
      id,
      [reservation.status],
      { status: 'cancelled', cancelledBy: actor.userId, cancelReason: cleaned },
      { changeCount },
    );
    if (!changed) assertSeen(await this.load(id), changeCount);
    if (!changed) throw new ReservationError('NOT_CANCELLABLE', 'This reservation can no longer be cancelled');
    await this.changeRequests.close({ reservationId: id }, 'cancelled');
    const updated = await this.load(id);
    await this.audit.record(
      'cancelled',
      actor,
      { type: 'reservation', id },
      {
        resourceId: updated.resourceId,
        holderUserId: updated.userId,
        byManager: !isHolder && isManager,
        reason: cleaned,
      },
    );
    this.notices.send('onCancelled', () =>
      this.notifier.onCancelled(updated, { byUserId: actor.userId, byHolder: isHolder }),
    );
    this.invalidateViews(updated.resourceId);
    return updated;
  }

  /** Ends an active booking now (endTime = now) and frees the slot. Holder or manager; `changeCount` as in `cancel`. */
  async endEarly(actor: ReservationActor, id: number, changeCount?: number | null): Promise<ReservationRow> {
    const { reservation, isHolder, isManager } = await this.getForActor(actor, id);
    assertSeen(reservation, changeCount);
    const now = this.clock();
    const active =
      reservation.status === 'confirmed' &&
      reservation.startTime.getTime() <= now.getTime() &&
      now.getTime() < reservation.endTime.getTime();
    if (!active) throw new ReservationError('NOT_ACTIVE', 'Only a running reservation can be ended early');
    const changed = await this.store.transition(
      id,
      ['confirmed'],
      { status: 'completed', endTime: now, endedEarlyAt: now },
      { changeCount },
    );
    if (!changed) assertSeen(await this.load(id), changeCount);
    if (!changed) throw new ReservationError('NOT_ACTIVE', 'Only a running reservation can be ended early');
    await this.changeRequests.close({ reservationId: id }, 'cancelled');
    const updated = await this.load(id);
    await this.audit.record(
      'ended_early',
      actor,
      { type: 'reservation', id },
      {
        resourceId: updated.resourceId,
        holderUserId: updated.userId,
        byManager: !isHolder && isManager,
      },
    );
    this.notices.send('onEndedEarly', () => this.notifier.onEndedEarly(updated, { byUserId: actor.userId }));
    this.invalidateViews(updated.resourceId);
    return updated;
  }

  /** Holder keeps the booking ("still needed" answer / keep the rest after stopping). Idempotent. */
  async keep(actor: ReservationActor, id: number): Promise<ReservationRow> {
    const reservation = await this.load(id);
    if (reservation.userId !== actor.userId)
      throw new ReservationError('RESERVATION_NOT_FOUND', 'Reservation not found');
    const live = reservation.status === 'pending' || reservation.status === 'confirmed';
    if (!live || reservation.endTime.getTime() <= this.clock().getTime()) {
      throw new ReservationError('ALREADY_FINISHED', 'This reservation is no longer active');
    }
    if (!reservation.keptAt) await this.store.transition(id, [reservation.status], { keptAt: this.clock() });
    this.invalidateViews(reservation.resourceId, { startBlocked: false });
    return this.load(id);
  }

  // -------------------------------------------------------------- approval

  approve(actor: ReservationActor, id: number, decision: Decision = {}): Promise<ReservationRow> {
    return this.decide(actor, id, 'confirmed', decision);
  }

  reject(actor: ReservationActor, id: number, decision: Decision = {}): Promise<ReservationRow> {
    return this.decide(actor, id, 'rejected', decision);
  }

  /** The booking, for someone who may decide on it; throws like an unknown booking for everyone else. */
  async loadForDecision(actor: ReservationActor, id: number): Promise<ReservationRow> {
    const reservation = await this.load(id);
    if (await this.managesVisible(actor, reservation.resourceId)) return reservation;
    // Like everywhere else, a booking the caller may not see does not exist for them. Only the holder,
    // who knows their own request, learns that deciding is not theirs to do.
    if (reservation.userId !== actor.userId) {
      throw new ReservationError('RESERVATION_NOT_FOUND', 'Reservation not found');
    }
    throw new ReservationError('FORBIDDEN', 'Only managers of this resource can decide on bookings');
  }

  private async decide(
    actor: ReservationActor,
    id: number,
    target: 'confirmed' | 'rejected',
    { reason, changeCount }: Decision,
  ): Promise<ReservationRow> {
    const reservation = await this.loadForDecision(actor, id);
    if (reservation.status !== 'pending')
      throw new ReservationError('NOT_PENDING', 'The reservation is not waiting for approval');
    if (reservation.startTime.getTime() <= this.clock().getTime()) {
      throw new ReservationError('ALREADY_STARTED', 'The reservation already started and can no longer be decided');
    }
    assertSeen(reservation, changeCount);
    const cleaned = cleanText(reason);
    const decision = { status: target, decidedBy: actor.userId, decisionReason: cleaned, decidedAt: this.clock() };
    // Also refuses a request whose times the holder changed since it was read.
    const changed = await this.context.persistence.transaction((scope) =>
      this.store.updateUnchanged(reservation, decision, scope),
    );
    if (!changed) throw new ReservationError('NOT_PENDING', 'The reservation is not waiting for approval');
    const updated = await this.load(id);
    await this.audit.record(
      target === 'confirmed' ? 'approved' : 'rejected',
      actor,
      { type: 'reservation', id },
      {
        resourceId: updated.resourceId,
        holderUserId: updated.userId,
        reason: cleaned,
      },
    );
    if (target === 'confirmed')
      this.notices.send('onConfirmed', () => this.notifier.onConfirmed(updated, { viaApproval: true }));
    else this.notices.send('onRejected', () => this.notifier.onRejected(updated));
    this.invalidateViews(updated.resourceId);
    return updated;
  }

  // -------------------------------------------------- disabling a resource

  countFutureBookings(resourceId: number): Promise<number> {
    return this.store.countFutureLive(resourceId, this.clock());
  }

  /**
   * Cancels every future pending/confirmed booking of the resource (reason `reservations disabled`) in
   * one serialized write, audits each and notifies the holders in the background. Callers that disable
   * the resource hold `withResourceLock` around this. Open change requests of the resource end with it; the holder
   * of a running booking, which stays, is told that the new time did not come about.
   */
  async cancelFutureBookings(actor: ReservationActor, resourceId: number): Promise<number> {
    const open = await this.changeRequests.findOpenOverlapping(resourceId, new Date(0), null, this.clock());
    const cancelled = await this.store.cancelFutureLive(resourceId, this.clock(), {
      status: 'cancelled',
      cancelledBy: actor.userId,
      cancelReason: DISABLED_REASON,
    });
    const gone = new Set(cancelled.map((reservation) => reservation.id));
    for (const request of open) {
      const booking = gone.has(request.reservationId) ? null : await this.store.findById(request.reservationId);
      if (booking) await this.closeRequest(booking, request, 'disabled', actor);
    }
    await this.changeRequests.close({ resourceId }, 'cancelled');
    for (const reservation of cancelled) {
      await this.audit.record(
        'cancelled',
        actor,
        { type: 'reservation', id: reservation.id },
        {
          resourceId,
          holderUserId: reservation.userId,
          byManager: reservation.userId !== actor.userId,
          reason: DISABLED_REASON,
          bulk: true,
        },
      );
    }
    this.notices.sendEach('onRemoved', cancelled, (reservation) =>
      this.notifier.onRemoved(reservation, { byUserId: actor.userId, reason: DISABLED_REASON }),
    );
    if (cancelled.length > 0) this.invalidateViews(resourceId);
    return cancelled.length;
  }

  // ------------------------------------------------ lowered session limit

  /**
   * Cancels the bookings a lowered session limit left without a slot: the newest-created not-yet-started ones first,
   * until every instant fits (see `selectExcessBookings`). Requested new times give way before any booking. Running bookings are never touched. Takes the resource lock;
   * idempotent, so it also serves the start-up and scheduler reconciliation. A higher limit cancels nothing, and so
   * does a resource that no longer exists (deleted: its bookings are not over capacity).
   * `actorUserId` null = no user (system): the audit then attributes each cancellation to its holder.
   */
  async cancelExcessBookings(resourceId: number, actorUserId: number | null): Promise<number> {
    return this.mutex.run(resourceId, async () => {
      const now = this.clock();
      const limit = await this.directory.findSessionLimit(resourceId);
      if (limit === null) return 0;
      const occupying = await this.occupancy.find({ resourceId, from: now, to: null, now });
      // Fast exit: with fewer bookings than slots nothing can overlap beyond the limit.
      if (occupying.length <= limit) return 0;
      const cancelled: ReservationRow[] = [];
      for (const victim of selectExcessBookings(occupying, limit, now)) {
        const booking = await this.store.findById(victim.id);
        if (!booking) continue;
        if (victim.changeRequestId !== undefined) await this.closeForCapacity(booking, victim, actorUserId);
        else if (await this.cancelForCapacity(booking, actorUserId)) cancelled.push(booking);
      }
      this.notices.sendEach('onRemoved', cancelled, (booking) =>
        this.notifier.onRemoved(booking, { byUserId: null, reason: CAPACITY_REDUCED_REASON }),
      );
      if (cancelled.length > 0) this.invalidateViews(resourceId);
      return cancelled.length;
    });
  }

  /** Ends a change request whose requested time lost its slot; the booking keeps its current time. */
  private async closeForCapacity(
    booking: ReservationRow,
    { changeRequestId }: Occupant,
    actorUserId: number | null,
  ): Promise<void> {
    const request = await this.changeRequests.findOpen(booking.id, this.clock());
    if (!request || request.id !== changeRequestId) return;
    await this.closeRequest(
      booking,
      request,
      'capacity',
      ReservationAudit.systemPrincipal(actorUserId ?? booking.userId),
    );
  }

  /** Ends a change request while its booking stays, audits it and tells the holder. */
  private async closeRequest(
    booking: ReservationRow,
    request: ChangeRequestRow,
    cause: 'capacity' | 'disabled',
    actor: ReservationActor,
  ): Promise<void> {
    const reason = cause === 'capacity' ? CAPACITY_REDUCED_REASON : DISABLED_REASON;
    if ((await this.changeRequests.close({ id: request.id }, 'cancelled', { decisionReason: reason })) !== 1) return;
    await this.audit.record(
      'change_closed',
      actor,
      { type: 'reservation', id: booking.id },
      { ...changeTimes(request), ...auditSubjectOf(booking), reason, bulk: true },
    );
    this.notices.send('onChangeClosed', () => this.notifier.onChangeClosed(booking, request, { cause }));
    this.invalidateViews(booking.resourceId, { startBlocked: false });
  }

  /** Cancels one booking that lost its slot and audits it; false when it changed meanwhile. */
  private async cancelForCapacity(booking: ReservationRow, actorUserId: number | null): Promise<boolean> {
    const patch = { status: 'cancelled' as const, cancelledBy: actorUserId, cancelReason: CAPACITY_REDUCED_REASON };
    // A check-in after the selection makes it a running booking: it keeps its slot.
    if (!(await this.store.transition(booking.id, [booking.status], patch, { notCheckedIn: true }))) return false;
    Object.assign(booking, patch);
    await this.changeRequests.close({ reservationId: booking.id }, 'cancelled');
    await this.audit.record(
      'cancelled',
      // The user who lowered the limit; without one, the holder (system principal).
      ReservationAudit.systemPrincipal(actorUserId ?? booking.userId),
      { type: 'reservation', id: booking.id },
      {
        resourceId: booking.resourceId,
        holderUserId: booking.userId,
        byManager: actorUserId !== null && actorUserId !== booking.userId,
        reason: CAPACITY_REDUCED_REASON,
        bulk: true,
      },
    );
    return true;
  }

  // ------------------------------------------- scheduler / hook transitions

  private async system(
    id: number,
    from: ReservationStatus[],
    changes: Partial<ReservationRow>,
    action: 'no_show' | 'expired' | null,
    guards: TransitionGuards,
  ): Promise<boolean> {
    const changed = await this.store.transition(id, from, changes, guards);
    if (changed) {
      await this.changeRequests.close({ reservationId: id }, 'cancelled');
      const updated = await this.load(id);
      this.invalidateViews(updated.resourceId);
      if (action)
        await this.audit.record(
          action,
          ReservationAudit.systemPrincipal(updated.userId),
          { type: 'reservation', id },
          {
            resourceId: updated.resourceId,
            holderUserId: updated.userId,
          },
        );
    }
    return changed;
  }

  /**
   * confirmed -> no_show, only while the booking still has no check-in. True only for the call that made
   * the transition (send the holder email then). Like the other two, it does nothing when the booking was moved
   * after the scheduler read it.
   */
  markNoShow(id: number): Promise<boolean> {
    const guards = { notCheckedIn: true, startedBy: this.clock() };
    return this.system(id, ['confirmed'], { status: 'no_show' }, 'no_show', guards);
  }

  /** pending -> expired (still pending at start). True only for the call that made the transition. */
  markExpired(id: number): Promise<boolean> {
    return this.system(id, ['pending'], { status: 'expired' }, 'expired', { startedBy: this.clock() });
  }

  /** confirmed -> completed after the end time passed. */
  markCompleted(id: number): Promise<boolean> {
    return this.system(id, ['confirmed'], { status: 'completed' }, null, { endedBy: this.clock() });
  }

  /** Holder started a session inside the check-in window. True when this call recorded the check-in. */
  async markCheckedIn(id: number, usageId: number, at: Date): Promise<boolean> {
    const affected = await tablesOf(this.context).reservations.update(
      { id, status: 'confirmed', checkedInAt: null },
      { checkedInAt: at, checkedInUsageId: usageId },
    );
    const checkedIn = affected === 1;
    if (checkedIn) {
      const booking = await this.store.findById(id);
      if (booking) this.invalidateViews(booking.resourceId);
    }
    return checkedIn;
  }
}
