import { ResourceFlowNodeType, ResourceFormAction, ResourceType } from '@attraccess/application-models';
import type {
  EndedDespiteDevice,
  UsageFormSubmissionDraft,
  UsageSession,
  UsageSessionUser,
} from '@attraccess/application-models';

import { optionalUserDisplayName } from '@attraccess/shared';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AUDIT_RECORDER, AuditActor, AuditRecorder, SYSTEM_AUDIT_ACTOR } from '../../../audit/recorder/audit-event';
import type { TransactionScope } from '../../../database/unit-of-work';
import type { FailedFlowStep } from '../../flows/execution/flow-execution.types';
import { ExternalEffectFailureError } from '../../flows/errors/external-effect-failure.error';
import { flowRefusalBehind } from '../../flows/errors/flow-execution.error';
import { NoUsageSessionError } from '../../flows/errors/no-usage-session.error';

import { ResourceFormsService } from '../../forms/forms.service';

import { FinalCollection } from '../../metering/resource-metering.service';

import { UsageResourceGate } from '../authorization/usage-resource-gate';

import { EndUsageSessionDto } from '../dtos/endUsageSession.dto';

import { AUTO_END_NOTES, autoEndReason } from '../session-duration/session-duration.rules';

import { SessionNoLongerDueError } from '../session-duration/session-no-longer-due.error';
import { SESSION_DEADLINE_STORE, SessionDeadlineStore } from '../session-duration/session-deadline-store.port';

import { TentativeSessionCancelledError } from '../errors/tentative-session-cancelled.error';
import { ProjectSwitchPendingError } from '../errors/project-switch-pending.error';

import { NotAllowedToForceEndError } from '../errors/not-allowed-to-force-end.error';
import { OwnSessionFormRequiredError } from '../errors/own-session-form-required.error';
import { SessionEndFailedError } from '../errors/session-end-failed.error';
import { MachineBusyError } from '../errors/machine-busy.error';
import { NamedSessionNotActiveError } from '../errors/named-session-not-active.error';
import { OwnSessionAlreadyEndedError } from '../errors/own-session-already-ended.error';
import { LifecycleInProgressError } from '../errors/lifecycle-in-progress.error';

import {
  ActiveSessionCounts,
  EndSessionOptions,
  RESOURCE_USAGE_LOG_CONTEXT,
  UsageLifecycle,
} from '../lifecycle/usage-lifecycle';

import { usageFlowPayload } from '../lifecycle/usage-flow-payload';

import { acrossProjectSwitches, ProjectSwitchWait } from './across-project-switches';
import { pickSessionToEnd } from './active-usage';

import { FailedSessionEnds } from './failed-session-ends';
import { endReasonOf, isEndedByPerson, type EndedUsageSession } from './session-end-origin';
import { SessionChangeTurns } from './session-change-turns';

import { UsageSessionNotifications } from './usage-session-notifications';

import { UsageSessionRecords } from './usage-session-records';

/** How long the final reading may be retried when a person ends a session whose device failed; a reader waits 60 s. */
const METER_RETRY_WINDOW_MS = 15_000;

export type SessionEndTarget = { kind: 'user'; userId: number } | { kind: 'all' };

/** Sessions a start or stop flow asked to end, picked when its end-session node ran. */
interface DeferredSessionEnds {
  usageIds: number[];
  notes: string;
  triggeredByUserId?: number;
}

/**
 * Stops, the turn every session change takes on its machine, and the ends of a user's or everybody's sessions
 * that flows ask for.
 */
@Injectable()
export class UsageSessionEnds {
  private readonly logger = new Logger(RESOURCE_USAGE_LOG_CONTEXT);

  constructor(
    private readonly lifecycle: UsageLifecycle,
    private readonly records: UsageSessionRecords,
    private readonly gate: UsageResourceGate,
    private readonly turns: SessionChangeTurns,
    private readonly resourceFormsService: ResourceFormsService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    private readonly notifications: UsageSessionNotifications,
    @Inject(SESSION_DEADLINE_STORE) private readonly deadlines: SessionDeadlineStore,
    private readonly failedEnds: FailedSessionEnds,
  ) {}

  async endSession(
    resourceId: number,
    user: UsageSessionUser,
    dto: EndUsageSessionDto,
    options: EndSessionOptions = {},
  ): Promise<EndedUsageSession> {
    const { followOwnSessionWithinMs, ...rest } = options;
    if (
      dto.usageId !== undefined &&
      followOwnSessionWithinMs !== undefined &&
      (await this.isOwnSession(resourceId, dto.usageId, user))
    ) {
      return this.endOwnNamedSession(
        resourceId,
        user,
        { ...dto, usageId: dto.usageId },
        rest,
        followOwnSessionWithinMs,
      );
    }
    return this.endFollowingSwitches(resourceId, user, dto, rest);
  }

  private endFollowingSwitches(
    resourceId: number,
    user: UsageSessionUser,
    dto: EndUsageSessionDto,
    options: EndSessionOptions,
    switchWait?: ProjectSwitchWait,
  ): Promise<EndedUsageSession> {
    const end = (named: EndUsageSessionDto) => {
      const attemptId = randomUUID();
      return this.runSessionChange(
        resourceId,
        attemptId,
        () => this.endSessionNow(resourceId, user, named, options, attemptId),
        options.withinSessionChange,
      );
    };
    if (!options.followProjectSwitch || dto.usageId === undefined) return end(dto);
    return acrossProjectSwitches(
      this.lifecycle.sessions,
      resourceId,
      dto.usageId,
      (usageId) => end({ ...dto, usageId }),
      switchWait,
    );
  }

  /** Whether the usage, running or not, is the user's own on this machine; continuations stay with their owner. */
  private async isOwnSession(resourceId: number, usageId: number, user: UsageSessionUser): Promise<boolean> {
    const session = await this.lifecycle.sessions.findSessionForEvent(usageId);
    return session?.resourceId === resourceId && session.userId === user.id;
  }

  /**
   * The session the reader named, or the part a project switch continued it as; never a newer session. A start, stop
   * or takeover of the machine that holds this end off (for example the web ending this very session a moment
   * earlier) is waited for within the same `waitMs`, so the answer says whether the named session still ran after it.
   */
  private async endOwnNamedSession(
    resourceId: number,
    user: UsageSessionUser,
    dto: EndUsageSessionDto & { usageId: number },
    options: EndSessionOptions,
    waitMs: number,
  ): Promise<EndedUsageSession> {
    try {
      return await this.endFollowingSwitches(
        resourceId,
        user,
        dto,
        { ...options, followProjectSwitch: true },
        // Refused before anything changed (the check runs first in the end's transaction), so trying again is safe.
        { waitMs, alsoRetry: (error) => error instanceof LifecycleInProgressError },
      );
    } catch (error) {
      if (error instanceof NamedSessionNotActiveError) throw new OwnSessionAlreadyEndedError();
      throw error;
    }
  }

  private async endSessionNow(
    resourceId: number,
    user: UsageSessionUser,
    dto: EndUsageSessionDto,
    options: EndSessionOptions,
    attemptId: string,
  ): Promise<EndedUsageSession> {
    // skipNoteNotification: flow-ended sessions carry an auto-generated note, not a human one — skip personnel notification.
    const { skipFormSubmissions = false, skipNoteNotification = false } = options;
    const auditOrigin = options.auditOrigin ?? ({ id: user.id, authenticationMethod: 'session' } satisfies AuditActor);

    this.logger.debug(`Ending session for resource ${resourceId} by user ${user.id}`, { dto });

    // Defer event emission until after the transaction commits to avoid stale reads in listeners
    let activeSession: UsageSession | null = null;
    let formSubmissions: UsageFormSubmissionDraft[] = [];
    let formSkipped = false;
    let activeSessionCounts: ActiveSessionCounts | undefined;
    const prepared = await this.lifecycle.transaction(async (scope) => {
      const sessionLimit = await this.lifecycle.getSessionLimit(scope, resourceId);
      const sharedMachine = sessionLimit > 1;
      // Under the machine's lock no switch can start any more, so this answer holds for the rest of the transaction.
      if (
        options.followProjectSwitch &&
        dto.usageId !== undefined &&
        (await this.lifecycle.sessions.isSessionBeingSwitched(dto.usageId, scope))
      ) {
        throw new ProjectSwitchPendingError();
      }
      await this.lifecycle.assertLifecycleAvailable(scope, resourceId, sharedMachine);
      const activeSessions = await this.records.getActiveSessionsForResource(resourceId, scope);
      activeSession = pickSessionToEnd(activeSessions, user, dto.usageId, sessionLimit);
      activeSessionCounts = {
        before: activeSessions.length,
        after: Math.max(0, activeSessions.length - 1),
        limit: sessionLimit,
      };
      if (sharedMachine && (await this.lifecycle.sessions.isSessionBeingEnded(activeSession.id, scope))) {
        // Changes of this machine take turns, so this is a stop cut off by a crash that is not cleaned up yet.
        throw new MachineBusyError();
      }

      const isSessionOwner = await this.gate.assertMayEndSession(activeSession, user);
      if (dto.force && !(await this.mayForceEnd(resourceId, user))) throw new NotAllowedToForceEndError();
      if (dto.skipForms && isSessionOwner) throw new OwnSessionFormRequiredError();
      if (options.autoEndReason) {
        // The row lock orders this end with an extension on another instance; the deadline is read after it.
        const locked = await this.deadlines.lockDeadline(activeSession.id, scope);
        // Extended (or ended and replaced) since the job found it: nothing to end any more.
        if (!locked?.autoEndAt || locked.autoEndAt.getTime() > Date.now()) throw new SessionNoLongerDueError();
      }

      const endTime = new Date();
      let endNotes = dto.notes;
      if (!isSessionOwner) {
        endNotes = `[By #${user.id} - ${optionalUserDisplayName(user) ?? ''}] ${endNotes ?? ''}`;
      }

      this.logger.debug(`Ending session ${activeSession.id} at ${endTime.toISOString()}`);

      const updateData = {
        endTime,
        endNotes,
        endReason: endReasonOf(activeSession, user, isSessionOwner, options),
      };

      if (!skipFormSubmissions && activeSession.resource?.type === ResourceType.Machine) {
        if (dto.skipForms) {
          formSkipped = await this.resourceFormsService.requiresForms(resourceId, ResourceFormAction.END, scope);
        } else {
          formSubmissions = await this.resourceFormsService.prepareRequiredSubmissions({
            resourceId,
            action: ResourceFormAction.END,
            submissions: dto.formSubmissions,
            userId: user.id,
            resourceUsageId: activeSession.id,
            scope,
          });
        }
      }

      const attempt = await this.lifecycle.sessions.saveAttempt(
        {
          id: attemptId,
          resourceId,
          kind: 'end',
          candidateUsageId: null,
          previousUsageId: activeSession.id,
          transitionTime: endTime,
          formSubmissions,
          billingItems: [],
        },
        scope,
      );
      return { activeSession, updateData, attempt };
    });

    let updatedUsage: UsageSession;
    let chargeTransactionId: number | undefined;
    let endedDespite: EndedDespiteDevice | undefined;
    let deviceFailure: ExternalEffectFailureError | null = null;
    const failedSteps: FailedFlowStep[] = [];
    try {
      deviceFailure = await this.runStopFlow(
        resourceId,
        {
          ...usageFlowPayload(prepared.activeSession, formSubmissions),
          endTime: prepared.updateData.endTime,
          endNotes: prepared.updateData.endNotes,
          activeSessions: activeSessionCounts,
        },
        // The requester stops it (maybe someone else's session); a flow end passes on the user who caused it.
        { lifecycleAttemptId: attemptId, actorUserId: auditOrigin.id ?? options.triggeredByUserId, failedSteps },
      );
      const plan = await this.failedEnds.planEnd(prepared.activeSession, dto.force === true, deviceFailure);
      if (deviceFailure && !plan) throw deviceFailure;
      const isLast = !activeSessionCounts?.after;
      if (plan === 'forced' && isLast) await this.failedEnds.lockUnreachedIpads(resourceId, failedSteps, attemptId);
      // Stop effects have run; only now read the final total. Failure leaves energy billing pending, not the stop undone.
      // The meter is often on the device that just failed, and a person waits for the answer: no long series of retries.
      const final: FinalCollection = await this.lifecycle.collectFinal(
        prepared.activeSession.id,
        prepared.attempt.transitionTime,
        plan && isEndedByPerson(options) ? new Date(Date.now() + METER_RETRY_WINDOW_MS) : undefined,
      );
      const writeEnd = async (scope: TransactionScope, despitePlan: typeof plan) => {
        const attempt = await this.lifecycle.getLifecycleAttempt(scope, attemptId, resourceId);
        await this.lifecycle.applyLifecycleDrafts(scope, attempt);
        const settled = await this.lifecycle.endAndSettle(
          scope,
          prepared.activeSession.id,
          prepared.updateData,
          final,
          'Usage session changed while ending',
        );
        chargeTransactionId = settled.chargeTransactionId;
        const idleResourceId = activeSessionCounts?.after === 0 ? resourceId : null;
        await this.lifecycle.settleDevicesOfEnd(scope, attemptId, { despiteFailure: !!despitePlan, idleResourceId });
        await this.lifecycle.sessions.deleteAttempt(attemptId, resourceId, scope);
        endedDespite =
          despitePlan === null
            ? undefined
            : await this.failedEnds.carryOut(despitePlan, resourceId, user, isEndedByPerson(options), scope);
        await this.audit.record(
          {
            domain: 'resource',
            action: 'usage_session.ended',
            actor: auditOrigin,
            subject: { type: 'resource', id: resourceId },
            details: {
              usageId: settled.ended.id,
              usageUserId: settled.ended.userId,
              ...(options.triggeredByUserId === undefined ? {} : { triggeredByUserId: options.triggeredByUserId }),
              ...(options.autoEndReason ? { endReason: `auto_${options.autoEndReason}` } : {}),
              ...(endedDespite ? { endedDespite } : {}),
              // Resource events hold strings and numbers only; one with a boolean is not recorded at all.
              ...(formSkipped ? { formSkipped: 'yes' } : {}),
            },
          },
          scope,
        );
        return settled.ended;
      };
      updatedUsage = await this.failedEnds.writeEnd(resourceId, plan, (despitePlan) =>
        this.lifecycle.transaction((scope) => writeEnd(scope, despitePlan)),
      );
    } catch (error) {
      const usageId = prepared.activeSession.id;
      await this.lifecycle.abortLifecycleAttempt(
        attemptId,
        resourceId,
        deviceFailure ? (scope) => this.failedEnds.recordFailedEnd(usageId, scope) : undefined,
      );
      if (!deviceFailure || error !== deviceFailure) throw error;
      const canForceEnd = isEndedByPerson(options) && (await this.mayForceEnd(resourceId, user));
      throw new SessionEndFailedError(deviceFailure, { usageId, canForceEnd });
    }
    const endedUsageIdToEmit = updatedUsage.id;
    await this.notifications.notifySessionEnded(
      resourceId,
      user,
      dto,
      updatedUsage,
      endedUsageIdToEmit,
      activeSession,
      skipNoteNotification,
      chargeTransactionId,
      options.autoEndReason,
    );

    return endedDespite ? { ...updatedUsage, endedDespite } : updatedUsage;
  }

  /** A user disabled since the tap at a reader may still end a session, but not leave a machine on. */
  private async mayForceEnd(resourceId: number, user: UsageSessionUser): Promise<boolean> {
    return !user.isDisabled && (await this.gate.mayManageMachine(resourceId, user));
  }

  /** Switches the machine off. Returns the failure of a device; a flow that refuses the end on purpose throws. */
  private async runStopFlow(
    resourceId: number,
    payload: object,
    options: Parameters<UsageLifecycle['runUsageFlow']>[5],
  ): Promise<ExternalEffectFailureError | null> {
    const trigger = ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STOPPED;
    try {
      await this.lifecycle.runUsageFlow(undefined, resourceId, trigger, payload, 'end', options);
      return null;
    } catch (error) {
      // A step may also fail on the flow itself, for example a template: that is no device, so nothing overrides it.
      const refusal = flowRefusalBehind(error);
      if (refusal) throw refusal;
      if (error instanceof ExternalEffectFailureError) return error;
      throw error;
    }
  }

  /**
   * Ends a session whose automatic end has passed, as the system: the end form is skipped, the stop flows run and
   * the bill settles as for any end. Returns `null` when there was nothing to end: another instance or a manual stop
   * got there first, or the session was extended meanwhile; also while its project is being changed (either mode).
   */
  async endSessionAutomatically(resourceId: number, usageId: number): Promise<UsageSession | null> {
    const session = await this.findEndableSession(resourceId, usageId);
    if (!session?.autoEndAt) return null;
    const reason = autoEndReason(session);
    try {
      return await this.endSession(
        resourceId,
        session.user as UsageSessionUser,
        { usageId, notes: AUTO_END_NOTES[reason] },
        {
          skipFormSubmissions: true,
          skipNoteNotification: true,
          auditOrigin: SYSTEM_AUDIT_ACTOR,
          autoEndReason: reason,
        },
      );
    } catch (error) {
      if (error instanceof SessionNoLongerDueError) return null;
      // A manual stop that won the race leaves nothing to report.
      if (!(await this.findEndableSession(resourceId, usageId))) return null;
      // Neither does a project change of the session that is under way and held this end up: the next run ends what
      // it leaves running. Other failures are still reported.
      if (heldUpByChange(error) && (await this.lifecycle.sessions.isSessionBeingSwitched(usageId))) return null;
      throw error;
    }
  }

  /**
   * On a machine shared by several people, starts, stops and takeovers run one at a time so the counts flows see
   * stay consistent. A limit of 1 keeps its immediate conflict. Ends deferred by the change's flows run right
   * after it, while the machine is still held, so no other start or stop slips in between.
   */
  async runSessionChange<T>(
    resourceId: number,
    attemptId: string,
    task: () => Promise<T>,
    withinSessionChange = false,
  ): Promise<T> {
    return this.turns.take(
      resourceId,
      () => this.runChangeThenDeferredEnds(resourceId, attemptId, task),
      withinSessionChange,
    );
  }

  private async runChangeThenDeferredEnds<T>(resourceId: number, attemptId: string, task: () => Promise<T>) {
    // Tells a restarting instance that this attempt is being worked on, so it leaves it alone.
    const stopKeepAlive = this.turns.coordination.keepAlive(attemptId);
    try {
      let result: T;
      try {
        result = await task();
      } catch (error) {
        // A start flow that ended its own new session finished on purpose: the ends it asked for still apply.
        if (error instanceof TentativeSessionCancelledError) await this.runDeferredSessionEnds(resourceId, attemptId);
        else this.deferredSessionEnds.delete(attemptId);
        throw error;
      }
      await this.runDeferredSessionEnds(resourceId, attemptId);
      return result;
    } finally {
      stopKeepAlive();
    }
  }

  /** Ends of other sessions requested by a start or stop flow; they run once that start or stop has finished. */
  private readonly deferredSessionEnds = new Map<string, DeferredSessionEnds[]>();

  private async runDeferredSessionEnds(resourceId: number, attemptId: string): Promise<void> {
    const deferred = this.deferredSessionEnds.get(attemptId) ?? [];
    this.deferredSessionEnds.delete(attemptId);
    for (const { usageIds, notes, triggeredByUserId } of deferred) {
      await this.endSessionsById(resourceId, usageIds, notes, true, undefined, triggeredByUserId).catch(
        (error: unknown) => this.logger.error(`Deferred session end failed for resource ${resourceId}`, error),
      );
    }
  }

  /**
   * Called by the flow end-session node from within a start or stop flow; fails now if a user has no session.
   * The sessions are picked now, so the session being started is never among them.
   */
  async deferSessionEnds(
    attemptId: string,
    resourceId: number,
    target: SessionEndTarget,
    notes: string,
    manager?: TransactionScope,
    triggeredByUserId?: number,
  ): Promise<void> {
    const sessions = await this.findEndableSessions(resourceId, target, manager);
    if (sessions.length === 0) return;
    const usageIds = sessions.map((session) => session.id);
    const ends = this.deferredSessionEnds.get(attemptId) ?? [];
    ends.push({ usageIds, notes, triggeredByUserId });
    this.deferredSessionEnds.set(attemptId, ends);
  }

  /** Ends the sessions a flow names. Sessions that are already being ended are skipped. */
  async endSessionsOfTarget(
    resourceId: number,
    target: SessionEndTarget,
    notes: string,
    manager?: TransactionScope,
    triggeredByUserId?: number,
  ): Promise<void> {
    const sessions = await this.findEndableSessions(resourceId, target, manager);
    await this.endSessionsById(
      resourceId,
      sessions.map((session) => session.id),
      notes,
      false,
      manager,
      triggeredByUserId,
    );
  }

  private async endSessionsById(
    resourceId: number,
    usageIds: number[],
    notes: string,
    withinSessionChange: boolean,
    manager?: TransactionScope,
    triggeredByUserId?: number,
  ): Promise<void> {
    let firstError: unknown;
    for (const usageId of usageIds) {
      // Another run may have ended it, or be ending it, since it was picked: nothing left to do then.
      const session = await this.findEndablePart(resourceId, usageId, manager);
      if (!session) continue;
      try {
        await this.endSession(
          resourceId,
          session.user,
          { notes, usageId: session.id },
          {
            skipFormSubmissions: true,
            skipNoteNotification: true,
            auditOrigin: SYSTEM_AUDIT_ACTOR,
            triggeredByUserId,
            withinSessionChange,
            followProjectSwitch: true,
            endedByFlow: true,
          },
        );
      } catch (error) {
        if (!(await this.findEndablePart(resourceId, usageId, manager))) continue;
        this.logger.warn(`Ending session ${usageId} of resource ${resourceId} from a flow failed`);
        firstError ??= error;
      }
    }
    if (firstError) throw firstError;
  }

  /** The endable record of a picked session: itself, or the part a project switch moved it on to. */
  private async findEndablePart(
    resourceId: number,
    pickedUsageId: number,
    context?: TransactionScope,
  ): Promise<UsageSession | null> {
    // One step at a time: a switch that commits between the two reads is still seen by the second.
    for (let usageId: number | null = pickedUsageId; usageId !== null;) {
      const session = await this.findEndableSession(resourceId, usageId, context);
      if (session) return session;
      usageId = await this.lifecycle.sessions.findContinuationId(usageId, context);
    }
    return null;
  }

  /** The published session, unless it has ended or another stop is already ending it. */
  private findEndableSession(
    resourceId: number,
    usageId: number,
    context?: TransactionScope,
  ): Promise<UsageSession | null> {
    return this.lifecycle.sessions.findEndableSession(resourceId, usageId, context);
  }

  /** A named user without any active session fails (NO_USAGE_SESSION); one whose session is ending is skipped. */
  private async findEndableSessions(
    resourceId: number,
    target: SessionEndTarget,
    context?: TransactionScope,
  ): Promise<UsageSession[]> {
    const sessions = (await this.records.getActiveSessionsForResource(resourceId, context)).filter(
      (session) => target.kind === 'all' || session.userId === target.userId,
    );
    if (target.kind === 'user' && sessions.length === 0) throw new NoUsageSessionError();
    if (sessions.length === 0) return sessions;
    const endingIds = await this.lifecycle.sessions.findSessionIdsBeingEnded(resourceId, context);
    return sessions.filter((session) => !endingIds.has(session.id));
  }
}

/** The refusals a pending lifecycle change gives an end that meets it. */
function heldUpByChange(error: unknown): boolean {
  return (
    error instanceof LifecycleInProgressError ||
    error instanceof ProjectSwitchPendingError ||
    error instanceof MachineBusyError
  );
}
