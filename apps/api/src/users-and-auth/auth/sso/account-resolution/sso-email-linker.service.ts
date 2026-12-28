import { Injectable, Logger } from '@nestjs/common';
import {
  AuthenticationType,
  SsoEmailLinking,
  type SSOProviderType,
  type SsoCredentialRecord,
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
  async tryLink(input: SsoEmailLinkInput, userId: number): Promise<UserAccount | null> {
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

    // Before the link moves: roles of the old provider would otherwise stay forever, as only it can revoke them.
    if (currentLink?.providerId && currentLink.providerId !== providerId) {
      await this.rbacService.syncSsoRoles(userId, [], currentLink.providerType, currentLink.providerId);
    }

    const linked = await this.usersService.withTransaction(async (transaction) => {
      await this.authService.replaceCredentialsWithSso(userId, { providerType, providerId, subject }, transaction);
      // Pending invitation and reset links would let someone set a password on the account again.
      return this.usersService.updateOne(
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
    });
    // Whoever was signed in with the old credentials has to sign in through the provider now.
    await this.sessionService.revokeAllUserSessions(userId);
    this.logger.log(`Linked user ${userId} to ${providerType} provider ${providerId} by verified email`);
    return linked;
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
    // owner. Safe without any credential (an invitation nobody accepted) or when the address came from the previous
    // provider: changing it in Attraccess leaves a verification token.
    const addressFromProvider = !!currentLink && !account.emailVerificationToken;
    if (!account.isEmailVerified && details.length > 0 && !addressFromProvider) return 'its email is not verified';

    if (isPrivileged(await this.rbacService.getEffectivePermissions(account.id, true))) return 'it is privileged';
    return null;
  }
}
