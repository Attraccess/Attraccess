import type { UsageSessionResource } from '@attraccess/application-models';
import { SupervisionMode } from '@attraccess/application-models';
import type { UsageSession, UsageSessionUser } from '@attraccess/application-models';

import { ForbiddenException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';

import { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';

import { NotAllowedToEndSessionError } from '../errors/not-allowed-to-end-session.error';

import { USAGE_SESSION_STORE, UsageSessionStore } from '../usage-session-store.port';

import { ResourceUsageImpossibleMaintenanceInProgressException } from '../../../exceptions/resource.maintenance.inUse.exception';

import { ReleaseNotPermittedException } from '../../../exceptions/release.not.permitted.exception';

import { ResourceNotFoundException } from '../../../exceptions/resource.notFound.exception';

import { ResourceUnhealthyException } from '../../../exceptions/resource.unhealthy.exception';

import { RbacService } from '../../../users-and-auth/rbac/rbac.service';

import { ResourceHealthService } from '../../health/resource-health.service';

import { ResourceIntroducersService } from '../../introducers/resourceIntroducers.service';

import { ResourceMaintenanceService } from '../../maintenances/maintenance.service';

import type { TransactionScope } from '../../../database/unit-of-work';
import { RESOURCE_USAGE_LOG_CONTEXT } from '../lifecycle/usage-lifecycle';

import { UsageAccessCache } from './usage-access-cache';

/** The checks in front of a usage action: maintenance, health, control permission and supervision. */
@Injectable()
export class UsageResourceGate {
  private readonly logger = new Logger(RESOURCE_USAGE_LOG_CONTEXT);

  constructor(
    @Inject(USAGE_SESSION_STORE) private readonly sessions: UsageSessionStore,
    private readonly resourceMaintenanceService: ResourceMaintenanceService,
    private readonly resourceHealthService: ResourceHealthService,
    private readonly resourceIntroducersService: ResourceIntroducersService,
    private readonly rbacService: RbacService,
    private readonly access: UsageAccessCache,
  ) {}

  async getResource(
    resourceId: number,
    user: UsageSessionUser,
    opts: { checkMaintenance: boolean; checkControlPermission: boolean },
    scope?: TransactionScope,
  ): Promise<UsageSessionResource> {
    const { checkMaintenance, checkControlPermission } = opts;

    const resource = await this.sessions.findResource(resourceId, scope);
    if (!resource) {
      this.logger.warn(`Resource ${resourceId} not found`);
      throw new ResourceNotFoundException(resourceId);
    }
    this.logger.debug(`Found resource ${resourceId}: ${resource.name}`);

    if (checkMaintenance) {
      // Single enforcement point for maintenance mode: only users who can manage maintenance
      // may start a session (or lock/unlock door, etc.). Applies to both manual and
      // schedule-triggered maintenances (see hasActiveMaintenance).
      const hasActiveMaintenance = await this.resourceMaintenanceService.hasActiveMaintenance(resourceId, scope);
      if (hasActiveMaintenance) {
        // Check if user can manage maintenance (which allows them to use during maintenance)
        const canManageMaintenance = await this.resourceMaintenanceService.canManageMaintenance(
          user,
          resourceId,
          scope,
        );

        if (!canManageMaintenance) {
          this.logger.warn(
            `User ${user.id} attempted to use resource ${resourceId} during maintenance window without permissions`,
          );
          throw new ResourceUsageImpossibleMaintenanceInProgressException(resourceId);
        }

        this.logger.debug(`User ${user.id} has maintenance permissions, allowing usage during maintenance window`);
      }

      // Health gate: block non-maintenance users when any health entry is unhealthy.
      // Users that can manage maintenance are intentionally allowed through so they can investigate/repair.
      const isUnhealthy = await this.resourceHealthService.isResourceUnhealthy(resourceId, scope);
      if (isUnhealthy) {
        const canManageMaintenance = await this.resourceMaintenanceService.canManageMaintenance(
          user,
          resourceId,
          scope,
        );
        if (!canManageMaintenance) {
          this.logger.warn(`User ${user.id} blocked from resource ${resourceId} because it is currently unhealthy`);
          throw new ResourceUnhealthyException(resourceId);
        }
        this.logger.debug(
          `User ${user.id} has maintenance permissions, allowing usage despite unhealthy state on resource ${resourceId}`,
        );
      }
    }

    if (checkControlPermission) {
      const canStartSession = await this.access.canControllResource(resourceId, user, scope);

      if (!canStartSession) {
        this.logger.warn(`User ${user.id} cannot control resource ${resourceId} - missing introduction`);
        throw await this.access.controlRefusal(resourceId, user.id, scope);
      }
    }

    return resource;
  }

  /**
   * Validates that a supervised start is permissible for the given resource and supervisor.
   *
   * Throws when:
   * - the resource does not allow supervision (supervisionMode is INTRODUCTION_REQUIRED),
   * - the requester selected themselves as supervisor,
   * - the supervisor does not exist,
   * - the supervisor is not an introducer for the resource.
   *
   * Does NOT check the requester's own introduction status: a supervised start exists precisely to
   * let a non-introduced user start under a qualified supervisor.
   */
  public async validateSupervisedStart(
    resourceId: number,
    requester: UsageSessionUser,
    supervisorUserId: number,
    scope?: TransactionScope,
    preloadedResource?: UsageSessionResource,
  ): Promise<void> {
    await this.assertSupportsSupervision(resourceId, scope, preloadedResource);

    if (supervisorUserId === requester.id) {
      throw new ReleaseNotPermittedException('You cannot supervise your own session');
    }

    if (!(await this.sessions.userExists(supervisorUserId, scope))) {
      throw new NotFoundException(`Supervisor with ID ${supervisorUserId} not found`);
    }

    const supervisorIsIntroducer = await this.resourceIntroducersService.isIntroducer(
      resourceId,
      supervisorUserId,
      true,
      scope,
    );

    if (!supervisorIsIntroducer) {
      throw new ForbiddenException('The selected supervisor is not authorized to supervise this resource');
    }
  }

  /**
   * Resolves the resource and asserts its supervisionMode permits supervised sessions at all.
   * Split out of {@link validateSupervisedStart} because the reader-armed flow (ATT-816) has no
   * named supervisor to validate yet — any eligible one may show up and tap.
   */
  public async assertSupportsSupervision(
    resourceId: number,
    scope?: TransactionScope,
    preloadedResource?: UsageSessionResource,
  ): Promise<UsageSessionResource> {
    const resource = preloadedResource ?? (await this.sessions.findResource(resourceId, scope));
    if (!resource) {
      throw new ResourceNotFoundException(resourceId);
    }

    if (
      resource.supervisionMode !== SupervisionMode.SUPERVISION_ALLOWED &&
      resource.supervisionMode !== SupervisionMode.SUPERVISION_REQUIRED
    ) {
      throw new ReleaseNotPermittedException('This resource does not support supervised sessions');
    }

    return resource;
  }

  /** Owners, supervisors, resource managers and maintainers may end a session; returns whether `user` owns it. */
  async assertMayEndSession(activeSession: UsageSession, user: UsageSessionUser): Promise<boolean> {
    const isSessionOwner = activeSession.user.id === user.id;
    // The supervisor of a supervised session may end it as well.
    const isSupervisor = activeSession.supervisorUserId != null && activeSession.supervisorUserId === user.id;

    if (!isSessionOwner && !isSupervisor && !(await this.mayManageMachine(activeSession.resourceId, user))) {
      this.logger.warn(
        `User ${user.id} not authorized to end session ${activeSession.id} owned by user ${activeSession.user.id}`,
      );
      throw new NotAllowedToEndSessionError();
    }
    return isSessionOwner;
  }

  /** Resource managers, and introducers and maintainers of the resource or one of its groups. */
  async mayManageMachine(resourceId: number, user: Pick<UsageSessionUser, 'id'>): Promise<boolean> {
    // Prefer already-populated effectivePermissions on the request-bound user (set by SessionStrategy)
    const userPermissions =
      (user as AuthenticatedUser).effectivePermissions ?? (await this.rbacService.getEffectivePermissions(user.id));
    if (userPermissions.has('resources.update')) return true;
    return this.resourceIntroducersService.canMaintain(resourceId, user.id, true);
  }

  /** Everybody {@link mayManageMachine} is true for. Introducers and maintainers may be disabled. */
  async machineManagerIds(resourceId: number): Promise<number[]> {
    const [holders, grants] = await Promise.all([
      this.rbacService.getActiveUserIdsWithPermission('resources.update'),
      this.resourceIntroducersService.getMany(resourceId),
    ]);
    return [...new Set([...holders, ...grants.map((grant) => grant.userId)])];
  }
}
