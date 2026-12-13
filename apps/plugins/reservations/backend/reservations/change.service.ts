import type { PluginContext, PluginTransactionScope } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import { Clock, PLUGIN_CONTEXT, RESERVATION_CLOCK, RESERVATION_NOTIFIER } from '../constants';
import { VisibilityService } from '../ical/visibility.service';
import { GlobalSettingsService } from '../settings/global-settings.service';
import { ResourceSettingsService } from '../settings/resource-settings.service';
import type { ResourceSettings } from '../settings/settings.model';
import type { ChangeRequestRow } from '../storage/change-request-table';
import type { ReservationRow } from '../storage/reservation-table';
import { AccessService } from './access.service';
import type { ReservationActor } from './actor';
import { ReservationAudit, auditSubjectOf, changeTimes } from './audit';
import { ChangeRequestStore } from './change-request.store';
import { ReservationError } from './errors';
import type { ReservationNotifier, TimeSpan } from './notifier';
import { ReservationService, assertSeen, cleanText } from './reservation.service';
import { ReservationStore } from './reservation.store';
import { blockedSpan, buffersFor, checkBookingRules, isShortening } from './rules';
import { isRunning } from './running';
import { SlotCheckService } from './slot-check.service';

const MINUTE_MS = 60_000;

export interface ChangeReservationInput {
  startTime?: Date;
  /** Without an end or duration the booking keeps its duration. */
  endTime?: Date;
  durationMinutes?: number;
  note?: string | null;
  /** `changeCount` of the booking the caller saw: refuses the change when the booking changed since. */
  changeCount?: number | null;
}

/** The answer of a manager to a change request. */
export interface ChangeDecision {
  reason?: string | null;
  /** The request the manager looked at: refuses the decision when a newer one took its place. */
  changeId?: number;
}

/** The reminders count from the start, so a booking with a new start gets them again. */
const RESET_FOR_NEW_START = {
  keptAt: null,
  stillNeededSentAt: null,
  reminder24hSentAt: null,
  handoverSentAt: null,
  overrunSentAt: null,
} satisfies Partial<ReservationRow>;

interface Target {
  startTime: Date;
  endTime: Date;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
}

/**
 * Changes the time of existing bookings. Everything runs under the resource lock of `ReservationService.create` and in
 * one transaction with a compare-and-set on status and times, so a lost race leaves the old booking as it was.
 *
 * Shortening applies at once, and so does a change by a manager of someone else's booking. When a holder moves or
 * extends an approved booking on a resource that needs approval, the booking stays and one open change request is kept
 * next to it until a manager decides (see `change-request-table.ts`).
 */
@Injectable()
export class ReservationChangeService {
  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(ReservationService) private readonly reservations: ReservationService,
    @Inject(ReservationStore) private readonly store: ReservationStore,
    @Inject(ChangeRequestStore) private readonly requests: ChangeRequestStore,
    @Inject(ResourceSettingsService) private readonly settings: ResourceSettingsService,
    @Inject(GlobalSettingsService) private readonly globalSettings: GlobalSettingsService,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(VisibilityService) private readonly visibility: VisibilityService,
    @Inject(SlotCheckService) private readonly slots: SlotCheckService,
    @Inject(RESERVATION_NOTIFIER) private readonly notifier: ReservationNotifier,
    @Inject(RESERVATION_CLOCK) private readonly clock: Clock,
  ) {}

  // ---------------------------------------------------------------- change

  /** Changes the times and/or the note of a booking (holder or manager). Returns the booking as it is afterwards. */
  async change(actor: ReservationActor, id: number, input: ChangeReservationInput): Promise<ReservationRow> {
    const { reservation, isHolder } = await this.reservations.getForActor(actor, id);
    return this.reservations.withResourceLock(reservation.resourceId, async () => {
      const before = await this.reservations.load(id);
      const now = this.clock();
      assertStillOpen(before, now);
      assertSeen(before, input.changeCount);
      const asked = requestedTimes(before, input);
      const note = input.note === undefined ? before.note : cleanText(input.note);
      if (asked && !sameTimes(before, asked)) {
        await this.applyTimes(actor, { before, asked, note, isHolder, now });
      } else {
        if (asked) await this.keepCurrentTime(actor, before, now, isHolder);
        if (note !== before.note) await this.changeNote(actor, before, note, isHolder);
      }
      return this.reservations.load(id);
    });
  }

  /** The note alone: nobody is notified, but the audit log tells who changed it (never the text). */
  private async changeNote(
    actor: ReservationActor,
    before: ReservationRow,
    note: string | null,
    isHolder: boolean,
  ): Promise<void> {
    if (!(await this.store.transition(before.id, [before.status], { note }))) return;
    await this.record('changed', actor, before, { noteChanged: true, byManager: !isHolder });
  }

  /** Choosing the current time again takes the holder's open request back; by a manager it is a refusal. */
  private async keepCurrentTime(
    actor: ReservationActor,
    booking: ReservationRow,
    now: Date,
    isHolder: boolean,
  ): Promise<void> {
    const open = await this.requests.findOpen(booking.id, now);
    if (!open) return;
    if (isHolder) await this.closeWithdrawn(actor, booking, open);
    else await this.closeRejected(actor, booking, open, null);
  }

  private async applyTimes(
    actor: ReservationActor,
    change: { before: ReservationRow; asked: TimeSpan; note: string | null; isHolder: boolean; now: Date },
  ): Promise<void> {
    const { before, asked, note, isHolder, now } = change;
    const settings = await this.settings.get(before.resourceId);
    const shortening = isShortening(before, asked.startTime, asked.endTime);
    if (!settings.enabled) {
      throw new ReservationError('RESERVATIONS_DISABLED', 'Reservations are disabled for this resource');
    }
    if (isHolder && !shortening) await this.assertMayBook(actor, settings);
    const needsApproval = settings.approvalRequired && isHolder && before.status === 'confirmed' && !shortening;
    if (needsApproval && (await this.isAskedAlready(before, asked, now))) {
      if (note !== before.note) await this.changeNote(actor, before, note, isHolder);
      return;
    }
    const needsDecision = needsApproval || before.status === 'pending';
    const target = await this.checkedTarget(before, asked, settings, now, needsDecision);
    const byManager = !isHolder && before.status === 'confirmed';
    const request = await this.context.persistence.transaction(async (scope) => {
      if (!shortening) await this.assertFree(scope, before, target, now);
      await this.requests.close({ reservationId: before.id }, 'replaced', {}, scope);
      if (needsApproval) {
        await this.write(before, { changeCount: before.changeCount + 1, note }, scope);
        return this.requests.insert(requestRow(before, target, now), scope);
      }
      const decided = byManager ? { decidedBy: actor.userId, decidedAt: now, decisionReason: null } : {};
      await this.write(before, { ...movedFields(before, target, now), ...decided, note }, scope);
      return null;
    });
    const noteChanged = note !== before.note;
    if (request) await this.announceRequest(actor, before, request, noteChanged);
    else await this.announceChange(actor, before, isHolder, noteChanged);
  }

  /** The same time once more leaves the open request as it is: the managers have been asked. */
  private async isAskedAlready(booking: ReservationRow, asked: TimeSpan, now: Date): Promise<boolean> {
    const open = await this.requests.findOpen(booking.id, now);
    return open !== null && sameTimes(open, asked);
  }

  /** Moving and extending need the same rights as booking; a manager never needs them for someone else's booking. */
  private async assertMayBook(actor: ReservationActor, settings: ResourceSettings): Promise<void> {
    const allowed =
      (await this.visibility.canSee(actor, settings.resourceId)) &&
      (await this.access.canBook(actor, settings.resourceId, settings)).allowed;
    if (!allowed) throw new ReservationError('NOT_ALLOWED_TO_BOOK', 'You are not allowed to book this resource');
  }

  /** The new time with its buffers; throws for every rule that needs no other bookings. */
  private async checkedTarget(
    before: ReservationRow,
    asked: TimeSpan,
    settings: ResourceSettings,
    now: Date,
    needsDecision: boolean,
  ): Promise<Target> {
    const { startTime, endTime } = asked;
    if (isRunning(before, now)) {
      if (startTime.getTime() !== before.startTime.getTime()) {
        throw new ReservationError('ALREADY_STARTED', 'The booking is running; only its end can be changed');
      }
      if (endTime.getTime() <= now.getTime()) {
        throw new ReservationError('IN_THE_PAST', 'The new end must be in the future; end the booking early instead');
      }
    }
    const timeZone = await this.globalSettings.getTimezone();
    const times = { start: startTime, end: endTime, now, old: before };
    const violation = checkBookingRules({ settings, timeZone, ...times, needsDecision });
    if (violation) throw violation;
    const target = { startTime, endTime, ...buffersFor(settings, before, startTime, endTime) };
    if (!isShortening(before, startTime, endTime)) {
      await this.slots.assertNoMaintenance(before.resourceId, blockedSpan(target));
    }
    return target;
  }

  private assertFree(scope: PluginTransactionScope, booking: ReservationRow, target: Target, now: Date): Promise<void> {
    const { resourceId, userId, id } = booking;
    return this.slots.assertFree(scope, { resourceId, userId, span: blockedSpan(target), now, except: id });
  }

  /** Writes only if the booking is as it was read; otherwise the whole change is rolled back. */
  private async write(
    before: ReservationRow,
    changes: Partial<ReservationRow>,
    scope: PluginTransactionScope,
  ): Promise<void> {
    if (!(await this.store.updateUnchanged(before, changes, scope))) {
      throw new ReservationError('CHANGED_MEANWHILE', 'The booking was changed at the same time; please try again');
    }
  }

  private async announceRequest(
    actor: ReservationActor,
    before: ReservationRow,
    request: ChangeRequestRow,
    noteChanged: boolean,
  ): Promise<void> {
    const booking = await this.reservations.load(before.id);
    await this.record('change_requested', actor, booking, { ...changeTimes(request), noteChanged });
    this.reservations.notices.send('onChangeRequested', () => this.notifier.onChangeRequested(booking, request));
    this.reservations.invalidateViews(booking.resourceId, { startBlocked: false });
  }

  private async announceChange(
    actor: ReservationActor,
    before: ReservationRow,
    byHolder: boolean,
    noteChanged: boolean,
  ): Promise<void> {
    const booking = await this.reservations.load(before.id);
    await this.record('changed', actor, booking, { ...timesOf(before, booking), byManager: !byHolder, noteChanged });
    this.notifyChanged(booking, before, { byHolder });
    // The managers see a request that still waits for them again, with its new time.
    if (booking.status === 'pending' && byHolder) {
      this.reservations.notices.send('onPending', () => this.notifier.onPending(booking));
    }
    this.reservations.invalidateViews(booking.resourceId);
  }

  private notifyChanged(
    booking: ReservationRow,
    before: ReservationRow,
    context: { byHolder: boolean; viaApproval?: boolean },
  ): void {
    const previous = { startTime: before.startTime, endTime: before.endTime };
    this.reservations.notices.send('onChanged', () => this.notifier.onChanged(booking, { previous, ...context }));
  }

  private record(
    action: Parameters<ReservationAudit['record']>[0],
    actor: ReservationActor,
    booking: ReservationRow,
    details: Record<string, string | boolean | null>,
  ): Promise<void> {
    const subject = { type: 'reservation', id: booking.id } as const;
    return this.reservations.auditLog.record(action, actor, subject, { ...auditSubjectOf(booking), ...details });
  }

  // --------------------------------------------------------- change requests

  /** A manager accepts the requested time: the booking moves there in one step. */
  async approve(actor: ReservationActor, id: number, decision: ChangeDecision = {}): Promise<ReservationRow> {
    const { resourceId } = await this.reservations.loadForDecision(actor, id);
    return this.reservations.withResourceLock(resourceId, async () => {
      const { before, request, now } = await this.loadOpen(id, decision.changeId);
      if (isRunning(before, now) && request.startTime.getTime() !== before.startTime.getTime()) {
        throw new ReservationError('ALREADY_STARTED', 'The booking is running; only its end can be changed');
      }
      const reason = cleanText(decision.reason);
      await this.slots.assertNoMaintenance(resourceId, blockedSpan(request));
      await this.context.persistence.transaction(async (scope) => {
        await this.assertFree(scope, before, request, now);
        const decided = { decidedBy: actor.userId, decidedAt: now, decisionReason: reason };
        if ((await this.requests.close({ id: request.id }, 'approved', decided, scope)) !== 1) throw noOpenChange();
        await this.write(before, { ...movedFields(before, request, now), ...decided }, scope);
      });
      const booking = await this.reservations.load(id);
      await this.record('change_approved', actor, booking, { ...changeTimes(request), reason });
      this.notifyChanged(booking, before, { byHolder: false, viaApproval: true });
      this.reservations.invalidateViews(resourceId);
      return booking;
    });
  }

  /** A manager refuses the requested time: the booking stays as it is. */
  async reject(actor: ReservationActor, id: number, decision: ChangeDecision = {}): Promise<ReservationRow> {
    await this.reservations.loadForDecision(actor, id);
    const { before, request } = await this.loadOpen(id, decision.changeId);
    if (!(await this.closeRejected(actor, before, request, cleanText(decision.reason)))) throw noOpenChange();
    return before;
  }

  private async closeRejected(
    actor: ReservationActor,
    booking: ReservationRow,
    request: ChangeRequestRow,
    reason: string | null,
  ): Promise<boolean> {
    const decided = { decidedBy: actor.userId, decidedAt: this.clock(), decisionReason: reason };
    if ((await this.requests.close({ id: request.id }, 'rejected', decided)) !== 1) return false;
    await this.record('change_rejected', actor, booking, { ...changeTimes(request), reason });
    this.reservations.notices.send('onChangeRejected', () =>
      this.notifier.onChangeRejected(booking, request, { reason }),
    );
    this.reservations.invalidateViews(booking.resourceId, { startBlocked: false });
    return true;
  }

  /** The holder takes the request back: the booking stays as it is. */
  async withdraw(actor: ReservationActor, id: number, changeId?: number): Promise<ReservationRow> {
    const { isHolder } = await this.reservations.getForActor(actor, id);
    if (!isHolder) throw new ReservationError('FORBIDDEN', 'Only the holder can take a change request back');
    const { before, request } = await this.loadOpen(id, changeId);
    if (!(await this.closeWithdrawn(actor, before, request))) throw noOpenChange();
    return before;
  }

  private async closeWithdrawn(
    actor: ReservationActor,
    booking: ReservationRow,
    request: ChangeRequestRow,
  ): Promise<boolean> {
    if ((await this.requests.close({ id: request.id }, 'withdrawn')) !== 1) return false;
    await this.record('change_withdrawn', actor, booking, { ...changeTimes(request) });
    this.reservations.invalidateViews(booking.resourceId, { startBlocked: false });
    return true;
  }

  private async loadOpen(
    id: number,
    changeId: number | undefined,
  ): Promise<{ before: ReservationRow; request: ChangeRequestRow; now: Date }> {
    const now = this.clock();
    const before = await this.reservations.load(id);
    const request = before.status === 'confirmed' ? await this.requests.findOpen(id, now) : null;
    if (!request) throw noOpenChange();
    if (changeId !== undefined && changeId !== request.id) {
      throw new ReservationError('CHANGED_MEANWHILE', 'The requested time was changed; please look at it again');
    }
    return { before, request, now };
  }

  /** Scheduler: ends the requests nobody decided in time. Each one is told at most once (compare-and-set). */
  async expireLapsed(now: Date): Promise<void> {
    for (const request of await this.requests.findLapsed(now)) {
      if ((await this.requests.close({ id: request.id }, 'expired')) !== 1) continue;
      const booking = await this.store.findById(request.reservationId);
      if (!booking) continue;
      const times = changeTimes(request);
      await this.record('change_closed', ReservationAudit.systemPrincipal(booking.userId), booking, times);
      this.reservations.notices.send('onChangeClosed', () =>
        this.notifier.onChangeClosed(booking, request, { cause: 'expired' }),
      );
      this.reservations.invalidateViews(booking.resourceId, { startBlocked: false });
    }
  }
}

const noOpenChange = () => new ReservationError('NO_OPEN_CHANGE', 'No change of this booking is waiting for approval');

const sameTimes = (a: TimeSpan, b: TimeSpan) =>
  a.startTime.getTime() === b.startTime.getTime() && a.endTime.getTime() === b.endTime.getTime();

const timesOf = (before: TimeSpan, after: TimeSpan) =>
  changeTimes({ oldStartTime: before.startTime, oldEndTime: before.endTime, ...spanOf(after) });

const spanOf = ({ startTime, endTime }: TimeSpan): TimeSpan => ({ startTime, endTime });

function assertStillOpen(booking: ReservationRow, now: Date): void {
  const live = booking.status === 'pending' || booking.status === 'confirmed';
  if (!live || booking.endTime.getTime() <= now.getTime()) {
    throw new ReservationError('NOT_CHANGEABLE', 'This reservation can no longer be changed');
  }
  if (booking.status === 'pending' && booking.startTime.getTime() <= now.getTime()) {
    throw new ReservationError('NOT_CHANGEABLE', 'The requested time has passed; please book again');
  }
}

/** The times the caller asks for, or null when only the note changes. */
function requestedTimes(before: TimeSpan, input: ChangeReservationInput): TimeSpan | null {
  if (!input.startTime && !input.endTime && input.durationMinutes === undefined) return null;
  const startTime = input.startTime ?? before.startTime;
  const durationMs =
    input.durationMinutes !== undefined
      ? input.durationMinutes * MINUTE_MS
      : before.endTime.getTime() - before.startTime.getTime();
  const endTime = new Date(startTime.getTime() + durationMs);
  if (!input.endTime) return { startTime, endTime };
  if (input.durationMinutes !== undefined && input.endTime.getTime() !== endTime.getTime()) {
    throw new ReservationError('INVALID_RANGE', 'endTime and durationMinutes contradict each other');
  }
  return { startTime, endTime: input.endTime };
}

function movedFields(before: ReservationRow, target: Target, now: Date): Partial<ReservationRow> {
  const newStart = target.startTime.getTime() !== before.startTime.getTime();
  return {
    startTime: target.startTime,
    endTime: target.endTime,
    bufferBeforeMinutes: target.bufferBeforeMinutes,
    bufferAfterMinutes: target.bufferAfterMinutes,
    changeCount: before.changeCount + 1,
    changedAt: now,
    ...(newStart ? RESET_FOR_NEW_START : {}),
  };
}

function requestRow(before: ReservationRow, target: Target, now: Date): Omit<ChangeRequestRow, 'id' | 'status'> {
  const firstStart = new Date(Math.min(before.startTime.getTime(), target.startTime.getTime()));
  return {
    reservationId: before.id,
    resourceId: before.resourceId,
    userId: before.userId,
    ...target,
    oldStartTime: before.startTime,
    oldEndTime: before.endTime,
    createdAt: now,
    expiresAt: isRunning(before, now) ? before.endTime : firstStart,
    decidedBy: null,
    decisionReason: null,
    decidedAt: null,
  };
}
