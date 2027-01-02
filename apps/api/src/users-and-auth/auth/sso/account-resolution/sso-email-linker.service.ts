import { Injectable, Logger } from '@nestjs/common';
import {
  AuthenticationType,
  SsoEmailLinking,
  type SSOProviderType,
  type SsoCredentialRecord,
  type SsoRoleChanges,
  type UserAccount,
} from '@attraccess/application-models';
import { RbacService } from '../../../rbac/rbac.service';
import { UsersService } from '../../../users/users.service';
import { AuthService } from '../../auth.service';
import { SessionService } from '../../session.service';

export interface SsoEmailLinkInput {
  providerType: SSOProviderType;
  providerId: number;
  subject: string;
  emailVerified: boolean | undefined;
  /** What the administrator allowed for this provider; undefined = off. */
  emailLinking?: SsoEmailLinking;
}

export interface SsoEmailLink {
  user: UserAccount;
  /** The provider the account moved away from and the roles of it that it lost; for the audit log. */
  released?: { providerType: SSOProviderType; providerId: number; changes: SsoRoleChanges };
}

/** Holders can take over other accounts or the system, so an email address alone never links their account. */
function isPrivileged(permissions: Set<string>): boolean {
  return [...permissions].some(
    (key) => key.startsWith('system.') || (key.startsWith('users.') && key !== 'users.read'),
  );
}

/**
 * Links an existing account to an SSO identity because the provider confirmed its email address, without asking for
 * the account password. Only for providers an administrator turned this on for. Whenever an account does not qualify,
 * the caller falls back to linking with the password.
 */
@Injectable()
export class SsoEmailLinker {
  private readonly logger = new Logger(SsoEmailLinker.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly authService: AuthService,
    private readonly rbacService: RbacService,
    private readonly sessionService: SessionService,
  ) {}

  /** The linked account, or null when it must not be linked by email. */
  async tryLink(input: SsoEmailLinkInput, userId: number): Promise<SsoEmailLink | null> {
    const { emailLinking = SsoEmailLinking.OFF, emailVerified, providerType, providerId, subject } = input;
    // An unknown state is not enough here: only an explicit confirmation by the provider counts.
    if (emailLinking === SsoEmailLinking.OFF || emailVerified !== true) return null;

    const account = await this.usersService.findOne({ id: userId }, ['authenticationDetails']);
    if (!account) return null;
    const currentLink = await this.authService.findSSOAuthenticationDetail(userId);
    const refusal = await this.refusal(account, currentLink, emailLinking);
    if (refusal) {
      this.logger.warn(`Not linking user ${userId} to ${providerType} provider ${providerId} by email: ${refusal}`);
      return null;
    }

    const previous = currentLink?.providerId && currentLink.providerId !== providerId ? currentLink : null;
    const link = await this.usersService.withTransaction(async (transaction): Promise<SsoEmailLink> => {
      // Providers are locked before the account's link (sso-link-lock.ts), so the new one comes before the role sync.
      await this.authService.lockSsoProvider(providerId, transaction);
      // Before the link moves: roles of the old provider would otherwise stay forever, as only it can revoke them.
      const released = previous && {
        providerType: previous.providerType,
        providerId: previous.providerId,
        changes: await this.rbacService.syncSsoRoles(
          userId,
          [],
          previous.providerType,
          previous.providerId,
          transaction,
        ),
      };
      await this.authService.replaceCredentialsWithSso(userId, { providerType, providerId, subject }, transaction);
      // Pending invitation and reset links would let someone set a password on the account again.
      const user = await this.usersService.updateOne(
        userId,
        {
          externalIdentifier: null,
          isEmailVerified: true,
          emailVerificationToken: null,
          emailVerificationTokenExpiresAt: null,
          passwordResetToken: null,
          passwordResetTokenExpiresAt: null,
        },
        transaction,
      );
      return { user, ...(released ? { released } : {}) };
    });
    if (link.released?.changes.removed.length) await this.rbacService.invalidateAllPermissions();
    await this.endSessions(userId);
    this.logger.log(`Linked user ${userId} to ${providerType} provider ${providerId} by verified email`);
    return link;
  }

  /**
   * Whoever was signed in with the old credentials has to sign in through the provider now. The link is committed, so
   * a failure is logged, not thrown: the sign-in goes on and the link still reaches the audit log.
   */
  private async endSessions(userId: number): Promise<void> {
    try {
      await this.sessionService.revokeAllUserSessions(userId);
    } catch (error) {
      this.logger.error(
        `Could not end the sessions of user ID: ${userId} after linking them to SSO`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  private async refusal(
    account: UserAccount,
    currentLink: SsoCredentialRecord | null,
    emailLinking: SsoEmailLinking,
  ): Promise<string | null> {
    if (account.isDisabled) return 'the account is disabled';
    if (currentLink && emailLinking !== SsoEmailLinking.RELINK) return 'it is linked to another SSO identity';

    const details = account.authenticationDetails ?? [];
    if (details.some((detail) => detail.type === AuthenticationType.TOTP)) return 'it uses two-factor authentication';

    // An unconfirmed address may have been typed in by somebody else, who would then share the account with its real
    // owner. Safe when nobody can act as the account (an invitation nobody accepted) or when the address came from the
    // previous provider: changing it in Attraccess leaves a verification token. A person whose SSO link was removed has
    // no credential left, but may still have passkeys or tokens, which linking would bring back to life.
    const addressFromProvider = !!currentLink && !account.emailVerificationToken;
    if (!account.isEmailVerified && !addressFromProvider) {
      if (details.length > 0 || (await this.authService.hasOtherAccess(account.id))) return 'its email is not verified';
    }

    if (isPrivileged(await this.rbacService.getEffectivePermissions(account.id, true))) return 'it is privileged';
    return null;
  }
}
