import type { SsoRoleHandling, SSOProviderType } from '@attraccess/application-models';
import type { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { ConflictException, Inject, Injectable, Logger } from '@nestjs/common';
import { identityAuditEvent } from '../../audit/policies/identity';
import { AUDIT_RECORDER, type AuditOrigin, type AuditRecorder } from '../../audit/recorder/audit-event';
import { UNIT_OF_WORK, type UnitOfWork } from '../../database/unit-of-work';
import { UserNotFoundException } from '../../exceptions/user.notFound.exception';
import { CREDENTIAL_STORE, type CredentialStore } from '../auth/credentials/credential-store.port';
import { SessionService } from '../auth/session.service';
import { SSO_PROVIDER_STORE, type SsoProviderStore } from '../auth/sso/providers/sso-provider.port';
import { RbacService } from '../rbac/rbac.service';
import { SsoProviderRolesService, type DeleteRolesRefusal } from '../rbac/sso-provider-roles.service';
import { UserPasswordService } from './user-password.service';
import { UsersService } from './users.service';

export interface UserSsoLink {
  linked: boolean;
  providerId: number | null;
  providerType: SSOProviderType | null;
  /** True when the provider of the link no longer exists: nobody can sign in with it. */
  providerDeleted: boolean;
  /** The roles the user holds through the provider. The key lets a client translate the system roles. */
  roles: { key: string; name: string }[];
  /** Why the caller may not remove those roles; null when they may, or there are none. */
  deleteRolesRefusal: DeleteRolesRefusal | null;
  emailConfigured: boolean;
}

export interface SsoDisconnectResult {
  /** Whether the user is sent the email with a link to set a password. */
  emailSent: boolean;
  /** True when the role was kept although removal was chosen, because it is the last administrator's. */
  administratorKept: boolean;
  /** True when the user is disconnected but signing them out failed. Setting a password for them ends the sessions. */
  sessionsLeftOpen: boolean;
}

/** Removes one user's SSO link, so that they sign in with a password again. */
@Injectable()
export class SsoDisconnectService {
  private readonly logger = new Logger(SsoDisconnectService.name);

  constructor(
    @Inject(CREDENTIAL_STORE) private readonly credentials: CredentialStore,
    @Inject(SSO_PROVIDER_STORE) private readonly providers: SsoProviderStore,
    private readonly providerRoles: SsoProviderRolesService,
    private readonly rbacService: RbacService,
    private readonly usersService: UsersService,
    private readonly passwordService: UserPasswordService,
    private readonly sessionService: SessionService,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  async describe(userId: number, actor: AuthenticatedUser): Promise<UserSsoLink> {
    await this.getUser(userId);
    const link = await this.credentials.findSso(userId);
    const emailConfigured = await this.passwordService.isMailConfigured();
    if (!link) {
      return {
        linked: false,
        providerId: null,
        providerType: null,
        providerDeleted: false,
        roles: [],
        deleteRolesRefusal: null,
        emailConfigured,
      };
    }
    const assignments = await this.providerRoles.assignments(link.providerType, link.providerId, userId);
    const roleIds = new Set(assignments.map((a) => a.roleId));
    const roles = roleIds.size > 0 ? await this.rbacService.getRoles(true) : [];
    return {
      linked: true,
      providerId: link.providerId,
      providerType: link.providerType,
      providerDeleted: !(await this.providerExists(link.providerType, link.providerId)),
      roles: roles.filter((role) => roleIds.has(role.id)).map(({ key, name }) => ({ key, name })),
      deleteRolesRefusal: assignments.length
        ? await this.providerRoles.deleteRefusal(assignments, await this.rbacService.ssoRoleActor(actor))
        : null,
      emailConfigured,
    };
  }

  async disconnect(
    userId: number,
    handling: SsoRoleHandling | undefined,
    actor: AuthenticatedUser,
    sessionId: string | undefined,
    origin: AuditOrigin,
  ): Promise<SsoDisconnectResult> {
    await this.rbacService.assertMayControlAccount(actor, userId);
    const user = await this.getUser(userId);
    const isSelf = actor.id === userId;
    const emailConfigured = await this.passwordService.isMailConfigured();
    // your own account only when a password can reach you
    if (isSelf && !emailConfigured) throw new ConflictException('SSO_SELF_LOCKOUT');

    const link = await this.credentials.findSso(userId);
    if (!link) throw new ConflictException('SSO_NOT_LINKED');
    const roleActor = await this.rbacService.ssoRoleActor(actor);

    const { providerExisted, release } = await this.uow.run(async (scope) => {
      const providerExisted = await this.credentials.lockSsoProvider(link.providerId, scope);
      await this.credentials.lockSsoLink(userId, scope);
      const current = await this.credentials.findSso(userId, scope);
      if (current?.providerId !== link.providerId) throw new ConflictException('SSO_NOT_LINKED');
      const release = await this.providerRoles.release(
        link.providerType,
        link.providerId,
        handling,
        roleActor,
        scope,
        userId,
      );
      await this.credentials.removeSsoByUser(userId, scope);
      return { providerExisted, release };
    });

    // audited before the sessions end, so a failing session store cannot drop the record of a committed change
    await this.audit.record(
      identityAuditEvent(
        'user_sso_disconnected',
        origin,
        { id: userId },
        {
          providerId: link.providerId,
          ...(release.handling ? { roleHandling: release.handling } : {}),
          ...(release.administratorKept ? { administratorKept: 'yes' } : {}),
        },
      ),
    );
    await this.rbacService.invalidateAllPermissions();
    const emailSent = emailConfigured && !user.isDisabled;
    if (emailSent) this.passwordService.notifySsoAccessRemoved([userId]);
    // a session of a deleted provider cannot be renewed through it, and may be the user's only way in
    const sessionsLeftOpen = providerExisted && !(await this.endSessions(userId, isSelf ? sessionId : undefined));

    return { emailSent, administratorKept: release.administratorKept, sessionsLeftOpen };
  }

  /** The user is disconnected already, so a repeated call would be refused: a failure is reported, not thrown. */
  private async endSessions(userId: number, keepSessionId: string | undefined): Promise<boolean> {
    try {
      await this.sessionService.revokeAllUserSessions(userId, keepSessionId);
      return true;
    } catch (error) {
      this.logger.error(
        `Could not end the sessions of user ID: ${userId} after disconnecting them from SSO`,
        error instanceof Error ? error.stack : String(error),
      );
      return false;
    }
  }

  private async providerExists(providerType: SSOProviderType, providerId: number): Promise<boolean> {
    const provider = await this.providers.findById(providerId);
    return provider?.type.toLowerCase() === providerType?.toLowerCase();
  }

  private async getUser(id: number) {
    const user = await this.usersService.findOne({ id });
    if (!user) throw new UserNotFoundException(id);
    return user;
  }
}
