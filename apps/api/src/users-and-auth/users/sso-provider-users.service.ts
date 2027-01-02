import { SsoUserHandling, type SSOProviderType, type SsoUserRelease } from '@attraccess/application-models';
import type { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { ConflictException, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import type { TransactionContext } from '../../database/transaction-context';
import { CREDENTIAL_STORE, type CredentialStore } from '../auth/credentials/credential-store.port';
import { RBAC_STORE, type RbacStore } from '../rbac/rbac.port';
import { RbacService } from '../rbac/rbac.service';
import { ADMINISTRATOR_ROLE_KEY } from '../rbac/sso-provider-roles.service';
import { USER_STORE, type UserStore } from './user-store.port';
import { UsersService } from './users.service';

/** How many linked users a deletion with "delete users" would keep, by the first reason that applies. */
export interface KeptSsoUsers {
  self: number;
  missingPermissions: number;
  activeSession: number;
  lastAdministrator: number;
}

export interface SsoUserPlan {
  /** Users who are not deleted and sign in with the provider. */
  linkedUserIds: number[];
  /** Those of them that may be deleted. */
  deletableUserIds: number[];
  kept: KeptSsoUsers;
}

export interface SsoUsersReleased {
  summary: SsoUserRelease;
  /** Accounts that stay and lost their link: they are told how to sign in. */
  freedUserIds: number[];
  /** Why accounts were kept although deleting was chosen. */
  kept: KeptSsoUsers;
  /** To record and count once the transaction has committed. */
  deleted: Array<{ id: number; locale: string | null }>;
}

const nobodyKept = (): KeptSsoUsers => ({
  self: 0,
  missingPermissions: 0,
  activeSession: 0,
  lastAdministrator: 0,
});

/** The users of an SSO provider that is being deleted: they are kept and freed, or deleted. */
@Injectable()
export class SsoProviderUsersService {
  constructor(
    @Inject(CREDENTIAL_STORE) private readonly credentials: CredentialStore,
    @Inject(USER_STORE) private readonly store: UserStore,
    @Inject(RBAC_STORE) private readonly rbacStore: RbacStore,
    private readonly rbacService: RbacService,
    private readonly usersService: UsersService,
  ) {}

  /** Who is linked to the provider, and who of them this actor could delete. */
  async plan(
    providerType: SSOProviderType,
    providerId: number,
    actor: AuthenticatedUser,
    context?: TransactionContext,
  ): Promise<SsoUserPlan> {
    const linkedUserIds = await this.credentials.findSsoUserIds(providerType, providerId, context);
    const kept = nobodyKept();
    const others = linkedUserIds.filter((id) => id !== actor.id);
    kept.self = linkedUserIds.length - others.length;

    const exceeding = await this.rbacService.findAccountsExceeding(actor, others, context);
    const controllable = others.filter((id) => !exceeding.has(id));
    kept.missingPermissions = exceeding.size;

    const inUse = new Set(await this.store.findUserIdsWithActiveUsage(controllable, context));
    const deletable = new Set(controllable.filter((id) => !inUse.has(id)));
    kept.activeSession = inUse.size;

    // The rule holds for the set as a whole: when every enabled administrator is in it, one stays.
    const administrators = await this.rbacStore.activeUserIdsWithRole(ADMINISTRATOR_ROLE_KEY, context);
    if (administrators.length > 0 && administrators.every((id) => deletable.has(id))) {
      deletable.delete(Math.min(...administrators));
      kept.lastAdministrator = 1;
    }

    return { linkedUserIds, deletableUserIds: [...deletable], kept };
  }

  /**
   * Deletes or keeps the provider's users and removes their links, in the transaction that deletes the provider. The
   * caller holds the lock on the provider, so no link appears meanwhile. Refuses without changing anything.
   */
  async release(
    providerType: SSOProviderType,
    providerId: number,
    handling: SsoUserHandling | undefined,
    actor: AuthenticatedUser,
    emailConfigured: boolean,
    context: TransactionContext,
  ): Promise<SsoUsersReleased> {
    await this.rbacStore.lockAdministratorGuard(context);
    const linked = await this.credentials.findSsoUserIds(providerType, providerId, context);
    // Without email nobody could get a new password to them: the acting administrator would lock themselves out.
    if (!emailConfigured && linked.includes(actor.id)) throw new ConflictException('SSO_SELF_LOCKOUT');
    if (linked.length > 0 && !handling) throw new ConflictException('SSO_USER_HANDLING_REQUIRED');

    let deleted: SsoUsersReleased['deleted'] = [];
    let kept = nobodyKept();
    if (linked.length > 0 && handling === SsoUserHandling.DELETE) {
      if (!actor.effectivePermissions?.has('users.delete')) throw new ForbiddenException('MISSING_USER_DELETE');
      // decided again here: the numbers the caller was shown may be out of date
      const plan = await this.plan(providerType, providerId, actor, context);
      deleted = await this.usersService.deleteManyWithin(plan.deletableUserIds, context);
      // someone who started a session since the plan is kept as well
      const startedNow = plan.deletableUserIds.length - deleted.length;
      kept = { ...plan.kept, activeSession: plan.kept.activeSession + startedNow };
    }

    const deletedIds = new Set(deleted.map((d) => d.id));
    const freedUserIds = linked.filter((id) => !deletedIds.has(id));
    await this.credentials.removeSsoByProvider(providerType, providerId, context);
    return {
      summary: {
        handling: linked.length > 0 ? (handling ?? null) : null,
        linked: linked.length,
        kept: freedUserIds.length,
        deleted: deleted.length,
      },
      freedUserIds,
      kept,
      deleted,
    };
  }
}
