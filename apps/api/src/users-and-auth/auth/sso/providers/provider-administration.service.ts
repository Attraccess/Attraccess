import { isDeepStrictEqual } from 'node:util';

import type { SsoProviderRecord, SsoRoleHandling } from '@attraccess/application-models';

import { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';

import { ForbiddenException, Injectable, Optional } from '@nestjs/common';

import { EventEmitter2 } from '@nestjs/event-emitter';

import { auditActorOf } from '../../../../audit/recorder/audit-event';

import { RbacService } from '../../../rbac/rbac.service';
import {
  SsoProviderRolesService,
  type SsoRoleActor,
  type SsoRoleImpact,
} from '../../../rbac/sso-provider-roles.service';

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

/**
 * Creating, changing and deleting SSO providers. Role settings need users.roles.manage, and a mapped role may
 * grant no permission the actor lacks. SSOService audits every change.
 */
@Injectable()
export class SsoProviderAdministrationService {
  constructor(
    private readonly ssoService: SSOService,
    private readonly rbacService: RbacService,
    private readonly providerRoles: SsoProviderRolesService,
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

  async getRoleImpact(providerId: number, actor: AuthenticatedUser): Promise<SsoRoleImpact> {
    const provider = await this.ssoService.getProviderById(providerId);
    return this.providerRoles.impact(provider.type, providerId, await this.roleActor(actor));
  }

  async delete(providerId: number, actor: AuthenticatedUser, handling?: SsoRoleHandling): Promise<void> {
    const roleActor = await this.roleActor(actor);
    await this.ssoService.deleteProvider(providerId, auditActorOf(actor), (provider, context) =>
      this.providerRoles.release(provider.type, provider.id, handling, roleActor, context),
    );
    // after the commit: removed rights must stop at once, here and on other instances
    await this.rbacService.invalidateAllPermissions();
    this.events?.emit(SsoProviderDeletedEvent.EVENT_NAME, new SsoProviderDeletedEvent(providerId));
  }

  private async roleActor(actor: AuthenticatedUser): Promise<SsoRoleActor> {
    return {
      id: actor.id,
      canManageRoles: actor.effectivePermissions?.has('users.roles.manage') ?? false,
      ceiling: await this.rbacService.getGrantCeiling(actor),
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
