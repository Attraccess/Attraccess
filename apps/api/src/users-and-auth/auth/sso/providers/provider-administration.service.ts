import { isDeepStrictEqual } from 'node:util';

import type { SsoProviderRecord, SsoRoleHandling, SsoUserHandling } from '@attraccess/application-models';

import { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';

import { ForbiddenException, Inject, Injectable, Logger, Optional } from '@nestjs/common';

import { EventEmitter2 } from '@nestjs/event-emitter';

import { identityAuditEvent } from '../../../../audit/policies/identity';
import {
  AUDIT_RECORDER,
  auditActorOf,
  type AuditOrigin,
  type AuditRecorder,
} from '../../../../audit/recorder/audit-event';
import { SessionService } from '../../session.service';
import { SsoProviderUsersService, type KeptSsoUsers } from '../../../users/sso-provider-users.service';
import { UserPasswordService } from '../../../users/user-password.service';
import { UsersService } from '../../../users/users.service';

import { RbacService } from '../../../rbac/rbac.service';
import { SsoProviderRolesService, type SsoRoleImpact } from '../../../rbac/sso-provider-roles.service';

import { CreateSSOProviderDto } from '../dto/create-sso-provider.dto';

import { UpdateSSOProviderDto } from '../dto/update-sso-provider.dto';

import { SSOProviderNotFoundException } from '../errors';

import { SSOService } from '../sso.service';

import { SsoProviderDeletedEvent } from '../sso-alert-events';

/** Null, undefined and an empty list all mean "defaults"; returns the list only when custom paths are set. */
function customRolePaths(value: string[] | null | undefined): string[] | null {
  return value && value.length > 0 ? value : null;
}

/** An omitted field means "unchanged"; otherwise compare entry by entry against the stored value. */
function sameRolePaths(incoming: string[] | null | undefined, stored: string[] | null | undefined): boolean {
  return incoming === undefined || isDeepStrictEqual(customRolePaths(incoming), customRolePaths(stored));
}

export interface SsoProviderImpact extends SsoRoleImpact {
  linkedUserCount: number;
  ownAccountLinked: boolean;
  emailConfigured: boolean;
  mayDeleteUsers: boolean;
  /** Linked users "delete users" would delete; the others are kept, for the reasons counted in `keptUsers`. */
  deletableUserCount: number;
  keptUsers: KeptSsoUsers;
  /** The roles to decide about when the deletable users are deleted. */
  afterUserDeletion: Pick<SsoRoleImpact, 'affectedUserCount' | 'deleteRolesRefusal'>;
}

export interface SsoProviderDeletionResult {
  /** Linked users whose accounts stay. */
  keptUsers: number;
  deletedUsers: number;
  /** Why accounts were kept although deleting was chosen; all zero otherwise. */
  keptReasons: KeptSsoUsers;
  /** Whether the kept users are sent the email with a link to set a password. Disabled accounts never are. */
  emailSent: boolean;
}

/**
 * Creating, changing and deleting SSO providers. Role settings need users.roles.manage, and a mapped role may
 * grant no permission the actor lacks. SSOService audits every change.
 */
@Injectable()
export class SsoProviderAdministrationService {
  private readonly logger = new Logger(SsoProviderAdministrationService.name);

  constructor(
    private readonly ssoService: SSOService,
    private readonly rbacService: RbacService,
    private readonly providerRoles: SsoProviderRolesService,
    private readonly providerUsers: SsoProviderUsersService,
    private readonly usersService: UsersService,
    private readonly passwordService: UserPasswordService,
    private readonly sessionService: SessionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    // optional: only the system alerts listen; a missing emitter (unit tests) just means nobody is told
    @Optional() private readonly events?: EventEmitter2,
  ) {}

  async getAll(): Promise<SsoProviderRecord[]> {
    return this.ssoService.getAllProviders();
  }

  async getOneWithConfiguration(providerId: number): Promise<SsoProviderRecord> {
    const provider = await this.ssoService.getProviderById(providerId);
    const withConfig = await this.ssoService.getProviderByTypeAndIdWithConfiguration(provider.type, providerId);
    if (!withConfig) throw new SSOProviderNotFoundException();
    return withConfig;
  }

  async create(createDto: CreateSSOProviderDto, actor: AuthenticatedUser): Promise<SsoProviderRecord> {
    const oidcMappings = createDto.oidcConfiguration?.roleMappings;
    const samlMappings = createDto.samlConfiguration?.roleMappings;
    if (oidcMappings !== undefined || samlMappings !== undefined) {
      this.assertCanManageSsoRoles(actor, 'SSO role mappings');
      await this.assertPermissionMappingCeiling(
        [oidcMappings, samlMappings],
        await this.rbacService.getGrantCeiling(actor),
      );
    }
    if (customRolePaths(createDto.oidcConfiguration?.roleClaimPaths)) {
      this.assertCanManageSsoRoles(actor, 'SSO role claim paths');
    }
    if (customRolePaths(createDto.samlConfiguration?.roleAttributeKeys)) {
      this.assertCanManageSsoRoles(actor, 'SSO role attribute keys');
    }
    return this.ssoService.createProvider(createDto, auditActorOf(actor));
  }

  async update(
    providerId: number,
    updateDto: UpdateSSOProviderDto,
    actor: AuthenticatedUser,
  ): Promise<SsoProviderRecord> {
    const before = await this.ssoService.getProviderById(providerId);

    const oidcMappings = updateDto.oidcConfiguration?.roleMappings;
    const samlMappings = updateDto.samlConfiguration?.roleMappings;

    if (oidcMappings !== undefined || samlMappings !== undefined) {
      this.assertCanManageSsoRoles(actor, 'SSO role mappings');
      await this.assertPermissionMappingCeiling(
        [oidcMappings, samlMappings],
        await this.rbacService.getGrantCeiling(actor),
      );
    }

    if (!sameRolePaths(updateDto.oidcConfiguration?.roleClaimPaths, before.oidcConfiguration?.roleClaimPaths)) {
      this.assertCanManageSsoRoles(actor, 'SSO role claim paths');
    }
    if (!sameRolePaths(updateDto.samlConfiguration?.roleAttributeKeys, before.samlConfiguration?.roleAttributeKeys)) {
      this.assertCanManageSsoRoles(actor, 'SSO role attribute keys');
    }

    return this.ssoService.updateProvider(providerId, updateDto, auditActorOf(actor));
  }

  /** What deleting the provider would mean for its users and their roles. */
  async getImpact(providerId: number, actor: AuthenticatedUser): Promise<SsoProviderImpact> {
    const provider = await this.ssoService.getProviderById(providerId);
    const roleActor = await this.rbacService.ssoRoleActor(actor);
    const [plan, emailConfigured, assignments] = await Promise.all([
      this.providerUsers.plan(provider.type, providerId, actor),
      this.passwordService.isMailConfigured(),
      this.providerRoles.assignments(provider.type, providerId),
    ]);
    const roles = await this.providerRoles.impactOf(assignments, roleActor);
    // with "delete users", only the accounts that stay have roles to decide about
    const deletable = new Set(plan.deletableUserIds);
    const remaining = assignments.filter((a) => !a.userDeleted && !deletable.has(a.userId));
    const afterUserDeletion = await this.providerRoles.impactOf(remaining, roleActor);
    return {
      ...roles,
      linkedUserCount: plan.linkedUserIds.length,
      ownAccountLinked: plan.linkedUserIds.includes(actor.id),
      emailConfigured,
      mayDeleteUsers: actor.effectivePermissions?.has('users.delete') ?? false,
      deletableUserCount: plan.deletableUserIds.length,
      keptUsers: plan.kept,
      afterUserDeletion: {
        affectedUserCount: afterUserDeletion.affectedUserCount,
        deleteRolesRefusal: remaining.length > 0 ? afterUserDeletion.deleteRolesRefusal : null,
      },
    };
  }

  async delete(
    providerId: number,
    actor: AuthenticatedUser,
    origin: AuditOrigin,
    { roleHandling, userHandling }: { roleHandling?: SsoRoleHandling; userHandling?: SsoUserHandling } = {},
  ): Promise<SsoProviderDeletionResult> {
    const roleActor = await this.rbacService.ssoRoleActor(actor);
    const emailConfigured = await this.passwordService.isMailConfigured();
    const { users, freedUserIds, keptReasons, deleted } = await this.ssoService.deleteProvider(
      providerId,
      auditActorOf(actor),
      async (provider, context) => {
        const released = await this.providerUsers.release(
          provider.type,
          provider.id,
          userHandling,
          actor,
          emailConfigured,
          context,
        );
        if (released.summary.handling === 'delete') {
          await this.providerRoles.discardDeletedUsers(provider.type, provider.id, context);
        }
        const roles = await this.providerRoles.release(provider.type, provider.id, roleHandling, roleActor, context);
        return {
          roles,
          users: released.summary,
          freedUserIds: released.freedUserIds,
          keptReasons: released.kept,
          deleted: released.deleted,
        };
      },
    );

    // everything below happens only after the commit; removed rights must stop first, here and on other instances
    await this.rbacService.invalidateAllPermissions();
    this.events?.emit(SsoProviderDeletedEvent.EVENT_NAME, new SsoProviderDeletedEvent(providerId));
    this.passwordService.notifySsoAccessRemoved(freedUserIds);
    // one record per account, so with many users this takes the longest
    for (const user of deleted) {
      this.usersService.recordDeletedUser(user);
      await this.audit.record(identityAuditEvent('user_deleted', origin, { id: user.id }));
    }
    // Last, and no further after a failure: with an unreachable session store every user would wait for its timeout.
    for (const [index, user] of deleted.entries()) {
      if (await this.sessionService.removeSessionsOfDeletedUser(user.id)) continue;
      const skipped = deleted.length - index - 1;
      if (skipped) this.logger.warn(`Left the stored sessions of ${skipped} more deleted users to expire on their own`);
      break;
    }

    return {
      keptUsers: users.kept,
      deletedUsers: users.deleted,
      keptReasons,
      emailSent: emailConfigured && freedUserIds.length > 0,
    };
  }

  private assertCanManageSsoRoles(actor: AuthenticatedUser, setting: string): void {
    if (!actor.effectivePermissions?.has('users.roles.manage')) {
      throw new ForbiddenException(`Configuring ${setting} requires users.roles.manage`);
    }
  }

  // Per-role ceiling: each mapped role must have permissions that are a subset of the actor's own
  private async assertPermissionMappingCeiling(
    mappings: Array<Record<string, string[]> | undefined>,
    actorPermissions: Set<string>,
  ): Promise<void> {
    const roleKeys = new Set(mappings.flatMap((m) => Object.keys(m ?? {})));
    if (roleKeys.size === 0) return;

    const allRoles = await this.rbacService.getRoles(true);
    const roleByKey = new Map(allRoles.map((r) => [r.key, r]));

    for (const roleKey of roleKeys) {
      const role = roleByKey.get(roleKey);
      if (!role) {
        throw new ForbiddenException(`Cannot map unknown role '${roleKey}'`);
      }
      const missing = role.rolePermissions.map((rp) => rp.permissionKey).filter((k) => !actorPermissions.has(k));
      if (missing.length > 0) {
        throw new ForbiddenException(
          `Cannot map role '${roleKey}': it grants permissions you do not hold (${missing.join(', ')})`,
        );
      }
    }
  }
}
