import { SsoRoleHandling, type SsoProviderAssignmentRecord, type SsoRoleRelease } from '@attraccess/application-models';
import { ConflictException, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import type { TransactionContext } from '../../database/transaction-context';
import { RBAC_STORE, type RbacStore } from './rbac.port';

/** Who decides about the roles, as far as deleting them is concerned. */
export interface SsoRoleActor {
  id: number;
  canManageRoles: boolean;
  /** The permissions the actor may revoke (RbacService.getGrantCeiling). */
  ceiling: Set<string>;
}

export const DELETE_ROLES_REFUSALS = ['MISSING_ROLE_MANAGEMENT', 'ROLES_EXCEED_OWN_PERMISSIONS'] as const;
export type DeleteRolesRefusal = (typeof DELETE_ROLES_REFUSALS)[number];

export interface SsoRoleImpact {
  /** Users who are not deleted and hold a role through the provider. */
  affectedUserCount: number;
  /** True when there are assignments at all, those of deleted accounts included: deleting then needs a choice. */
  hasRoleAssignments: boolean;
  /** Why this actor may not delete the roles; null when they may. */
  deleteRolesRefusal: DeleteRolesRefusal | null;
}

const ADMINISTRATOR_ROLE_KEY = 'administrator';

const countUsers = (assignments: SsoProviderAssignmentRecord[]) =>
  new Set(assignments.filter((a) => !a.userDeleted).map((a) => a.userId)).size;

/** The role assignments of an SSO provider that is being deleted. */
@Injectable()
export class SsoProviderRolesService {
  constructor(@Inject(RBAC_STORE) private readonly store: RbacStore) {}

  async impact(providerType: string, providerId: number, actor: SsoRoleActor): Promise<SsoRoleImpact> {
    const assignments = await this.store.findSsoProviderAssignments(providerType, providerId);
    return {
      affectedUserCount: countUsers(assignments),
      hasRoleAssignments: assignments.length > 0,
      deleteRolesRefusal: await this.deleteRefusal(assignments, actor),
    };
  }

  /** The users who are not deleted and hold a role through the provider, with the roles. */
  async assignments(providerType: string, providerId: number): Promise<SsoProviderAssignmentRecord[]> {
    return this.store.findSsoProviderAssignments(providerType, providerId);
  }

  /** Why the actor may not delete these assignments; null when they may. */
  refusalFor(assignments: SsoProviderAssignmentRecord[], actor: SsoRoleActor): Promise<DeleteRolesRefusal | null> {
    return this.deleteRefusal(assignments, actor);
  }

  /**
   * Removes the assignments of deleted accounts: deleting their users has settled what happens to them. The caller
   * holds the lock on the provider and the administrator guard.
   */
  async discardDeletedUsers(providerType: string, providerId: number, context: TransactionContext): Promise<void> {
    const assignments = await this.store.findSsoProviderAssignments(providerType, providerId, context);
    await this.store.removeAssignments(
      assignments.filter((a) => a.userDeleted).map((a) => a.id),
      context,
    );
  }

  /**
   * Deletes or keeps the provider's assignments, in the transaction that deletes the provider. The caller holds the
   * lock on the provider, so no sync adds assignments meanwhile. Refuses without changing anything.
   */
  async release(
    providerType: string,
    providerId: number,
    handling: SsoRoleHandling | undefined,
    actor: SsoRoleActor,
    context: TransactionContext,
    /** Only this user's assignments, when one user is disconnected. */
    onlyUserId?: number,
  ): Promise<SsoRoleRelease> {
    await this.store.lockAdministratorGuard(context);
    const all = await this.store.findSsoProviderAssignments(providerType, providerId, context);
    const assignments = onlyUserId === undefined ? all : all.filter((a) => a.userId === onlyUserId);
    if (assignments.length === 0) return { handling: null, affectedUsers: 0, administratorKept: false };
    if (!handling) throw new ConflictException('SSO_ROLE_HANDLING_REQUIRED');
    const release: SsoRoleRelease = { handling, affectedUsers: countUsers(assignments), administratorKept: false };

    const ids = assignments.map((a) => a.id);
    if (handling === SsoRoleHandling.CONVERT) {
      await this.store.convertToManualAssignments(ids, context);
      return release;
    }

    const refusal = await this.deleteRefusal(assignments, actor, context);
    if (refusal) throw new ForbiddenException(refusal);

    const kept = await this.administratorToKeep(assignments, actor.id, context);
    if (kept) {
      await this.store.convertToManualAssignments([kept.id], context);
      release.administratorKept = true;
    }
    await this.store.removeAssignments(
      ids.filter((id) => id !== kept?.id),
      context,
    );
    return release;
  }

  private async deleteRefusal(
    assignments: SsoProviderAssignmentRecord[],
    actor: SsoRoleActor,
    context?: TransactionContext,
  ): Promise<DeleteRolesRefusal | null> {
    if (!actor.canManageRoles) return 'MISSING_ROLE_MANAGEMENT';
    for (const roleId of new Set(assignments.map((a) => a.roleId))) {
      const role = await this.store.findRoleById(roleId, context);
      if ((role?.rolePermissions ?? []).some((rp) => !actor.ceiling.has(rp.permissionKey))) {
        return 'ROLES_EXCEED_OWN_PERMISSIONS';
      }
    }
    return null;
  }

  /**
   * The last administrator keeps their role: when deleting all of these assignments would leave no enabled
   * administrator, this is the one to keep (the actor, else the one with the oldest assignment).
   */
  private async administratorToKeep(
    assignments: SsoProviderAssignmentRecord[],
    actorId: number,
    context: TransactionContext,
  ): Promise<SsoProviderAssignmentRecord | null> {
    const candidates = assignments
      .filter((a) => a.roleKey === ADMINISTRATOR_ROLE_KEY && !a.userDeleted && !a.userDisabled)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id - b.id);
    if (candidates.length === 0) return null;
    const excluded = assignments.map((a) => a.id);
    if (await this.store.hasEnabledRoleHolder(candidates[0].roleId, excluded, context)) return null;
    return candidates.find((a) => a.userId === actorId) ?? candidates[0];
  }
}
