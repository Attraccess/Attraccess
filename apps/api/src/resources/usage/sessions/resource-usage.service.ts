import { ProjectChangeMode } from '@attraccess/application-models';
import type { ListSort, UsageHistorySortField } from '@attraccess/application-models';
import type {
  ReleaseOrigin,
  UsageBillingItemDraft,
  UsageSession,
  UsageSessionUser,
} from '@attraccess/application-models';

import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';

import type { TransactionScope } from '../../../database/unit-of-work';

import { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';

import type { AuditActor } from '../../../audit/recorder/audit-event';

import { UserPermissionsChangedEvent } from '../../../users-and-auth/rbac/events/user-permissions-changed.event';

import { ResourceChangedEvent } from '../../events/resource-changed.event';

import { ResourceIntroducerChangedEvent } from '../../introducers/events/resource-introducer-changed.event';

import { UsageAccessCache } from '../authorization/usage-access-cache';

import { UsageResourceGate } from '../authorization/usage-resource-gate';

import { EndUsageSessionDto } from '../dtos/endUsageSession.dto';

import { StartUsageSessionDto } from '../dtos/startUsageSession.dto';

import { UpdateUsageSessionProjectDto } from '../dtos/updateUsageSessionProject.dto';

import { EndSessionOptions, StartSessionOptions, UsageLifecycle } from '../lifecycle/usage-lifecycle';

import { pickSessionToEnd } from './active-usage';
import { findLatestPartId } from './across-project-switches';

import { UsageDoorActions } from './usage-door-actions';

import { SessionEndTarget, UsageSessionEnds } from './usage-session-ends';

import type { EndedUsageSession } from './session-end-origin';
import { UsageSessionRecords } from './usage-session-records';

import { UsageSessionProjectReassign } from './usage-session-project-reassign';
import { UsageSessionProjectSwitch } from './usage-session-project-switch';
import { ProjectChangeOptions, UsageSessionProjectChanges } from './usage-session-project-changes';

import { SwitchUsageSessionProjectDto } from '../dtos/switchUsageSessionProject.dto';

import { UsageSessionStartPreparation } from './usage-session-start-preparation';

import { UsageSessionStarts } from './usage-session-starts';

import { UsageSessionExtensions } from '../session-duration/usage-session-extensions';

import { ExtendUsageSessionDto } from '../dtos/extendUsageSession.dto';

export { EndSessionOptions, StartSessionOptions } from '../lifecycle/usage-lifecycle';

/** The resource record the supervision checks work with. */
type GateResource = Awaited<ReturnType<UsageResourceGate['assertSupportsSupervision']>>;

/**
 * Usage sessions of resources: starts, stops, takeovers, door actions and their reads. The work is done by the
 * usage collaborators; this facade keeps one entry point for controllers, flows, readers and plugins.
 */
@Injectable()
export class ResourceUsageService implements OnModuleInit, OnModuleDestroy {
  constructor(
    private readonly lifecycle: UsageLifecycle,
    private readonly access: UsageAccessCache,
    private readonly gate: UsageResourceGate,
    private readonly records: UsageSessionRecords,
    private readonly doors: UsageDoorActions,
    private readonly preparation: UsageSessionStartPreparation,
    private readonly starts: UsageSessionStarts,
    private readonly ends: UsageSessionEnds,
    private readonly extensions: UsageSessionExtensions,
    private readonly projectSwitch: UsageSessionProjectSwitch,
    private readonly projectReassign: UsageSessionProjectReassign,
    private readonly projectChanges: UsageSessionProjectChanges,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.lifecycle.recoverInterruptedLifecycles();
    this.access.startCleanup();
    this.lifecycle.startSweep();
    this.access.subscribe();
  }

  /** Whether the billing module is in effect; without it flows add nothing to a bill. */
  isBillingAvailable(): Promise<boolean> {
    return this.lifecycle.isBillingAvailable();
  }

  onModuleDestroy(): void {
    this.access.stopCleanup();
    this.lifecycle.stopSweep();
    this.access.unsubscribe();
  }

  /**
   * The caller's own active session when `preferUserId` has one, otherwise the newest.
   * Identical to the single-session behaviour at limit 1.
   */
  public async getActiveSession(
    resourceId: number,
    transactionalEntityManager?: TransactionScope,
    preferUserId?: number,
  ): Promise<UsageSession | null> {
    return this.records.getActiveSession(resourceId, transactionalEntityManager, preferUserId);
  }

  /** All active sessions of one resource, earliest started first. */
  public async getActiveSessionsForResource(
    resourceId: number,
    transactionalEntityManager?: TransactionScope,
  ): Promise<UsageSession[]> {
    return this.records.getActiveSessionsForResource(resourceId, transactionalEntityManager);
  }

  /** The record a session runs on as: the given one, unless its project was switched since. */
  public findLatestPartId(usageId: number, context?: TransactionScope): Promise<number> {
    return findLatestPartId(this.lifecycle.sessions, usageId, context);
  }

  public async getActiveSessions(resourceIds: number[]): Promise<Map<number, UsageSession[]>> {
    return this.records.getActiveSessions(resourceIds);
  }

  /** The user's running sessions on every machine, earliest started first. */
  public async getActiveSessionsOfUser(userId: number): Promise<UsageSession[]> {
    return this.records.getActiveSessionsOfUser(userId);
  }

  public async getActiveSessionOverview(
    resourceId: number,
    userId: number,
  ): Promise<{
    usage: UsageSession | null;
    usages: UsageSession[];
    activeSessionCount: number;
    maxParallelSessions: number;
    isFull: boolean;
  }> {
    return this.records.getActiveSessionOverview(resourceId, userId);
  }

  /**
   * Opens a session for a viewer. Allowed: their own, any when `canViewAll`, and project-linked ones for members of
   * that project (as on main, whatever their activity access). Otherwise `redact` gives the view they may have, or
   * the session does not exist for them: always a 404, so nothing tells a hidden session from a missing one.
   */
  async getSessionDetails(
    resourceId: number,
    usageId: number,
    user: AuthenticatedUser,
    canViewAll = false,
    redact?: (usage: UsageSession) => UsageSession,
  ): Promise<UsageSession> {
    return this.records.getSessionDetails(resourceId, usageId, user, canViewAll, redact);
  }

  async getResourceUsageHistory(
    resourceId: number,
    page = 1,
    limit = 10,
    userId?: number,
    sort: ListSort<UsageHistorySortField> = {},
    startedAfter?: Date,
  ): Promise<{ data: UsageSession[]; total: number }> {
    return this.records.getResourceUsageHistory(resourceId, page, limit, userId, sort, startedAfter);
  }

  async updateSessionProject(
    resourceId: number,
    usageId: number,
    user: UsageSessionUser,
    dto: UpdateUsageSessionProjectDto,
  ): Promise<UsageSession> {
    return this.records.updateSessionProject(resourceId, usageId, user, dto);
  }

  async lockDoor(resourceId: number, user: UsageSessionUser): Promise<UsageSession> {
    return this.doors.lockDoor(resourceId, user);
  }

  async isAccessOnlyDoor(resourceId: number): Promise<boolean> {
    return this.doors.isAccessOnlyDoor(resourceId);
  }

  async unlockDoor(resourceId: number, user: UsageSessionUser, origin?: ReleaseOrigin): Promise<UsageSession> {
    return this.doors.unlockDoor(resourceId, user, origin);
  }

  async unlatchDoor(resourceId: number, user: UsageSessionUser, origin?: ReleaseOrigin): Promise<UsageSession> {
    return this.doors.unlatchDoor(resourceId, user, origin);
  }

  async openDoor(resourceId: number, user: UsageSessionUser, origin?: ReleaseOrigin): Promise<UsageSession> {
    return this.doors.openDoor(resourceId, user, origin);
  }

  /**
   * Read-only can-start precheck (ATT-1187): raises the refusals a start would raise, except balance, flows and
   * form handling. Plugin pre-start hooks only run for users who pass it.
   */
  async precheckStart(
    resourceId: number,
    user: UsageSessionUser,
    dto: { forceTakeOver?: boolean },
    supervisorUserId: number | null = null,
  ): Promise<void> {
    return this.preparation.precheckStart(resourceId, user, dto, supervisorUserId);
  }

  /** See {@link UsageSessionStartPreparation.resolveStartRequest}: call it before any other step of a start. */
  async resolveStartRequest<T extends { forceTakeOver?: boolean }>(resourceId: number, dto: T): Promise<T> {
    return this.preparation.resolveStartRequest(resourceId, dto);
  }

  findStartSetupRefusals(resourceId: number) {
    return this.preparation.findSetupRefusals(resourceId);
  }

  async startSession(
    resourceId: number,
    user: UsageSessionUser,
    dto: StartUsageSessionDto,
    options: StartSessionOptions = {},
  ): Promise<UsageSession> {
    return this.starts.startSession(resourceId, user, dto, options);
  }

  async endSession(
    resourceId: number,
    user: UsageSessionUser,
    dto: EndUsageSessionDto,
    options: EndSessionOptions = {},
  ): Promise<EndedUsageSession> {
    return this.ends.endSession(resourceId, user, dto, options);
  }

  /** The running session an end with this `usageId` would mean; refused like that end when the user may not end it. */
  public async findSessionToEnd(resourceId: number, user: UsageSessionUser, usageId?: number): Promise<UsageSession> {
    const sessions = await this.records.getActiveSessionsForResource(resourceId);
    const limit = await this.lifecycle.getSessionLimit(undefined, resourceId);
    const session = pickSessionToEnd(sessions, user, usageId, limit);
    await this.gate.assertMayEndSession(session, user);
    return session;
  }

  /** Whether the user manages the machine and may force the end of a session on it. */
  public mayManageMachine(resourceId: number, user: Pick<UsageSessionUser, 'id'>): Promise<boolean> {
    return this.gate.mayManageMachine(resourceId, user);
  }

  /** Everybody who manages the machine, whether they can sign in or not. */
  public machineManagerIds(resourceId: number): Promise<number[]> {
    return this.gate.machineManagerIds(resourceId);
  }

  /** Refuses a project change that can be told to fail before anything is asked of the person. */
  public assertSessionProjectSwitchable(
    resourceId: number,
    user: UsageSessionUser,
    dto: SwitchUsageSessionProjectDto,
  ): Promise<void> {
    return this.projectChanges.assertChangeable(resourceId, user, dto);
  }

  /**
   * Changes the project of the caller's running session without stopping the machine: of the whole session, or by
   * splitting it, as `dto.mode` says.
   */
  async switchSessionProject(
    resourceId: number,
    user: UsageSessionUser,
    dto: SwitchUsageSessionProjectDto,
    options: ProjectChangeOptions = {},
  ): Promise<UsageSession> {
    return dto.mode === ProjectChangeMode.WHOLE_SESSION
      ? this.projectReassign.reassignProject(resourceId, user, dto, options)
      : this.projectSwitch.switchProject(resourceId, user, dto, options);
  }

  /** Moves the automatic end of a running session later; refused past its cap. */
  async extendSession(
    resourceId: number,
    user: UsageSessionUser,
    dto: ExtendUsageSessionDto,
    auditOrigin?: AuditActor,
  ): Promise<UsageSession> {
    return this.extensions.extendSession(resourceId, user, dto, auditOrigin);
  }

  /** Ends a session at its deadline as the system; `null` when it was already ended or extended. */
  async endSessionAutomatically(resourceId: number, usageId: number): Promise<UsageSession | null> {
    return this.ends.endSessionAutomatically(resourceId, usageId);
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
    return this.ends.deferSessionEnds(attemptId, resourceId, target, notes, manager, triggeredByUserId);
  }

  /** Ends the sessions a flow names. Sessions that are already being ended are skipped. */
  async endSessionsOfTarget(
    resourceId: number,
    target: SessionEndTarget,
    notes: string,
    manager?: TransactionScope,
    triggeredByUserId?: number,
  ): Promise<void> {
    return this.ends.endSessionsOfTarget(resourceId, target, notes, manager, triggeredByUserId);
  }

  /** A flow may end the tentative session it was started for before it becomes visible. */
  async cancelLifecycleCandidate(attemptId: string, resourceId: number): Promise<void> {
    return this.lifecycle.cancelLifecycleCandidate(attemptId, resourceId);
  }

  /**
   * Claim and discard the candidate before dispatching stopped-flow effects. `actorUserId` is the user whose start
   * or takeover this was; its stop flow runs on their behalf.
   */
  async endLifecycleCandidate(
    attemptId: string,
    resourceId: number,
    endNotes: string,
    actorUserId?: number,
  ): Promise<void> {
    return this.lifecycle.endLifecycleCandidate(attemptId, resourceId, endNotes, actorUserId);
  }

  /** Billing flow effects belong to the attempt until the entire lifecycle succeeds. */
  async stageLifecycleBillingItem(
    attemptId: string,
    resourceId: number,
    usageId: number | undefined,
    item: Omit<UsageBillingItemDraft, 'usageId'>,
  ): Promise<void> {
    return this.lifecycle.stageLifecycleBillingItem(attemptId, resourceId, usageId, item);
  }

  /** Aborts the lifecycle attempts no running API instance works on any more (see {@link UsageLifecycle}). */
  public async recoverInterruptedLifecycles(sweep = false): Promise<void> {
    return this.lifecycle.recoverInterruptedLifecycles(sweep);
  }

  public async validateSupervisedStart(
    resourceId: number,
    requester: UsageSessionUser,
    supervisorUserId: number,
    transactionalEntityManager?: TransactionScope,
    preloadedResource?: GateResource,
  ): Promise<void> {
    return this.gate.validateSupervisedStart(
      resourceId,
      requester,
      supervisorUserId,
      transactionalEntityManager,
      preloadedResource,
    );
  }

  public async assertSupportsSupervision(
    resourceId: number,
    transactionalEntityManager?: TransactionScope,
    preloadedResource?: GateResource,
  ): Promise<GateResource> {
    return this.gate.assertSupportsSupervision(resourceId, transactionalEntityManager, preloadedResource);
  }

  public async canControllResource(
    resourceId: number,
    user: UsageSessionUser,
    transactionalEntityManager?: TransactionScope,
  ): Promise<boolean> {
    return this.access.canControllResource(resourceId, user, transactionalEntityManager);
  }

  // The access cache listens to these events itself; the handlers stay callable here as before.
  handleIntroductionChanged(): void {
    this.access.handleIntroductionChanged();
  }

  handleGroupIntroductionChanged(): void {
    this.access.handleGroupIntroductionChanged();
  }

  handleGroupIntroducerChanged(): void {
    this.access.handleGroupIntroducerChanged();
  }

  handleIntroducerChanged(event: ResourceIntroducerChangedEvent): void {
    this.access.handleIntroducerChanged(event);
  }

  handleResourceChanged(event: ResourceChangedEvent): void {
    this.access.handleResourceChanged(event);
  }

  handleUserPermissionsChanged(event: UserPermissionsChangedEvent): void {
    this.access.handleUserPermissionsChanged(event);
  }
}
