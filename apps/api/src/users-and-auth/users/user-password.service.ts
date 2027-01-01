import { randomUUID } from 'node:crypto';
import { ForbiddenException, Inject, Injectable, Logger } from '@nestjs/common';
import type { UserAccount, UserRecord } from '@attraccess/application-models';
import { UsersService } from './users.service';
import { AuthService, type ChangePasswordOptions } from '../auth/auth.service';
import { EmailService } from '../../email/email.service';
import { TokenHashService } from '../../encryption/token-hash.service';
import { PasswordPolicyService } from '../password-policy/password-policy.service';
import { PasswordPolicyViolationException } from '../password-policy/password-policy.errors';
import { UserNotFoundException } from '../../exceptions/user.notFound.exception';
import { MailRequestLimitService } from '../rate-limiting/mail-request-limit.service';
import { MailboxLimitReachedException } from '../rate-limiting/exceptions';
import { BackgroundMailRequests, stackWithoutAddress } from './background-mail-requests';
import { assertMailConfigured, isMailConfigured } from './email-send-error.util';
import { ChangePasswordDto } from './dtos/changePassword.dto';
import { SetUserPasswordDto } from './dtos/setUserPassword.dto';
import type { PasswordResetTokenStatus } from './dtos/checkPasswordResetToken.dto';
import { BruteForceProtectionService } from '../rate-limiting/brute-force.service';
import { RecoveryNoticesService } from '../auth/two-factor-recovery/recovery-notices.service';
import { RECOVERY_CHAIN_BLOCK_MS } from '../auth/two-factor-recovery/recovery-constants';
import {
  TWO_FACTOR_RECOVERY_STORE,
  type TwoFactorRecoveryStore,
} from '../auth/two-factor-recovery/two-factor-recovery-store.port';

/**
 * Password reset request, reset-token redemption and password changes by an administrator or the user.
 */
@Injectable()
export class UserPasswordService {
  private readonly logger = new Logger(UserPasswordService.name);
  readonly mailRequests = new BackgroundMailRequests(this.logger);

  constructor(
    private readonly usersService: UsersService,
    private readonly authService: AuthService,
    private readonly emailService: EmailService,
    private readonly tokenHashService: TokenHashService,
    private readonly passwordPolicyService: PasswordPolicyService,
    @Inject(TWO_FACTOR_RECOVERY_STORE) private readonly recoveryStore: TwoFactorRecoveryStore,
    private readonly recoveryNotices: RecoveryNoticesService,
    private readonly mailLimits: MailRequestLimitService,
    private readonly bruteForce: BruteForceProtectionService,
  ) {}

  /** The end of the 7 days after an administrator recovered the user's two-factor sign-in, or null. */
  private async resetBlockedUntil(userId: number): Promise<Date | null> {
    const { adminCodeIssuedAt } = await this.recoveryStore.getUserState(userId);
    if (!adminCodeIssuedAt) return null;
    const until = new Date(adminCodeIssuedAt.getTime() + RECOVERY_CHAIN_BLOCK_MS);
    return until > new Date() ? until : null;
  }

  /**
   * Answers everyone the same, whatever the account behind the address: everything that depends on it happens after
   * the answer. Only missing mail settings are refused.
   */
  public async requestPasswordReset(email: string): Promise<void> {
    await assertMailConfigured(this.emailService);
    void this.mailRequests.start('Password reset request', email, () => this.sendPasswordReset(email));
  }

  private async sendPasswordReset(email: string): Promise<void> {
    const user = await this.usersService.findOne({ email });
    if (!user) {
      this.logger.debug('Password reset requested for an unknown address');
      return;
    }
    if (await this.usersService.isSSOUser(user.id)) {
      this.logger.debug(`Password reset requested for SSO user ID: ${user.id}, nothing to reset here`);
      return;
    }

    const blockedUntil = await this.resetBlockedUntil(user.id);
    try {
      // Counted before the token is created: over the limit the newest link keeps working.
      await this.mailLimits.countMail('passwordReset', user.email, async () => {
        // Email must not undo what an administrator just did: for 7 days after a two-factor recovery no reset link is
        // sent, only a notice.
        if (blockedUntil) {
          await this.recoveryNotices.passwordResetBlocked(user, blockedUntil);
          return;
        }
        const token = await this.authService.generatePasswordResetToken(user.email);
        if (!token) throw new UserNotFoundException(user.id);
        await this.emailService.sendPasswordResetEmail(user, token);
        this.logger.debug(`Password reset e-mail sent to user ID: ${user.id}`);
      });
    } catch (error) {
      if (error instanceof MailboxLimitReachedException) return;
      this.logger.error(
        `Could not send the password reset email to user ID: ${user.id}`,
        stackWithoutAddress(error, user.email),
      );
    }
  }

  /**
   * Tells users whose sign-in with an SSO provider was removed, with a link to set a password. In the background and
   * one after the other: the removal is committed, so a slow or failing mail server is only logged. Disabled users get
   * nothing, and without mail settings nobody does. A shutdown does not wait: the log names the users before and says
   * when all were handled, and "Forgot password?" works for whoever was missed.
   */
  public notifySsoAccessRemoved(userIds: number[]): void {
    if (userIds.length === 0) return;
    // a queue of its own per call: one user must not wait for the many of a deleted provider
    void this.mailRequests.start('SSO access removed emails', `sso-access-removed-${randomUUID()}`, async () => {
      if (!(await this.isMailConfigured())) return;
      this.logger.log(`Sending the SSO access removed email to user IDs: ${userIds.join(', ')}`);
      for (const userId of userIds) {
        await this.sendSsoAccessRemoved(userId);
      }
      this.logger.log(`Handled the SSO access removed emails of ${userIds.length} users`);
    });
  }

  public async isMailConfigured(): Promise<boolean> {
    return isMailConfigured(this.emailService);
  }

  private async sendSsoAccessRemoved(userId: number): Promise<void> {
    try {
      const user = await this.usersService.findOne({ id: userId });
      if (!user || user.isDisabled) return;
      // in the queue of the address, so that this link and one the user asked for do not arrive in the wrong order
      await this.mailRequests.start('SSO access removed email', user.email, () => this.sendPasswordSetupLink(user));
    } catch (error) {
      this.logger.error(
        `Could not send the SSO access removed email to user ID: ${userId}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  private async sendPasswordSetupLink(user: UserAccount): Promise<void> {
    try {
      // as for a reset request: after a two-factor recovery only a notice goes out
      const blockedUntil = await this.resetBlockedUntil(user.id);
      if (blockedUntil) {
        await this.recoveryNotices.passwordResetBlocked(user, blockedUntil);
        return;
      }
      const token = await this.authService.generatePasswordResetToken(user.email);
      if (!token) return;
      await this.emailService.sendSsoAccessRemovedEmail(user, token);
    } catch (error) {
      this.logger.error(
        `Could not send the SSO access removed email to user ID: ${user.id}`,
        stackWithoutAddress(error, user.email),
      );
    }
  }

  /** What a reset link is good for. Changes nothing and leaves the link usable. */
  public async checkPasswordResetToken(userId: number, token: string): Promise<PasswordResetTokenStatus> {
    await this.userOfResetToken(userId, token);
    return (await this.resetBlockedUntil(userId)) ? 'blockedAfterTwoFactorRecovery' : 'usable';
  }

  /**
   * The account a reset link belongs to. Every link that does not work gets the same answer, so that the answer does
   * not tell whether an account exists or signs in through SSO.
   */
  private async userOfResetToken(userId: number, token: string): Promise<UserRecord> {
    const refuse = (reason: string) => {
      this.logger.debug(`${reason} for user ID: ${userId}`);
      return new ForbiddenException('Invalid token');
    };

    const user = await this.usersService.findOne({ id: userId });
    if (!user) throw refuse('No user');
    if (user.passwordResetToken !== this.tokenHashService.hashToken(token)) throw refuse('Invalid reset token');
    if (!user.passwordResetTokenExpiresAt || user.passwordResetTokenExpiresAt < new Date()) {
      throw refuse('Expired reset token');
    }
    if (await this.usersService.isSSOUser(userId)) throw refuse('Reset token of an SSO user');
    return user;
  }

  public async changePasswordViaResetToken(userId: number, body: ChangePasswordDto): Promise<void> {
    this.logger.debug(`Changing password for user ID: ${userId}`);

    const user = await this.userOfResetToken(userId, body.token);

    // Checked only after the token: before it, the answer would tell anyone which accounts were recently recovered.
    if (await this.resetBlockedUntil(userId)) {
      throw new ForbiddenException('PasswordResetBlockedAfterTwoFactorRecovery');
    }

    await this.assertPolicyAllows(user, body.password);

    // Consume the token before changing the password, so that a failure on the way never leaves the link usable again.
    // The consumption is a single conditional write, so exactly one of any number of concurrent requests with the
    // same token gets to change the password.
    if (!(await this.usersService.consumePasswordResetToken(userId, user.passwordResetToken))) {
      this.logger.debug(`Reset token of user ID ${userId} was already consumed`);
      throw new ForbiddenException('Invalid token');
    }

    // Recorded before the password changes: a failure afterwards must not leave a reset by email unrecorded, which would
    // let an administrator recovery follow it without the 7-day wait.
    await this.recoveryStore.markPasswordResetByEmail(userId, new Date());
    this.mailLimits.forget('passwordReset', user.email);
    await this.replacePassword(user, body.password);
    // Not awaited: the link is used up by now, so an answer that fails with the mail server would send the visitor on
    // to a dead link although the new password works.
    this.notifyOwnPasswordChanged(user);
  }

  /**
   * Sets another user's password on behalf of an administrator, whose rights the caller has checked. `onReplaced` runs
   * as soon as the password is replaced, also when ending the sessions or sending the email fails afterwards.
   */
  public async setUserPassword(id: number, body: SetUserPasswordDto, onReplaced?: () => Promise<void>): Promise<void> {
    const user = await this.usersService.findOne({ id });
    if (!user) {
      this.logger.debug(`User not found with ID: ${id}`);
      throw new UserNotFoundException(id);
    }
    await this.assertPolicyAllows(user, body.password);

    // A password an administrator set is no proof that the person is who they say (ATT-1471): for 7 days a two-factor
    // recovery of this user needs the method in person. Recorded before the change: an email goes out afterwards,
    // and a failed send must not leave the password changed but unrecorded.
    await this.recoveryStore.markPasswordSetByAdmin(id, new Date());
    await this.replacePassword(user, body.password, onReplaced);
    await this.authService.notifyPasswordChanged(user);

    this.logger.debug(`Password successfully updated for user ID: ${id}`);
  }

  /**
   * Replaces the password of a user who has just proven the old one. The caller holds the account's attempt lock and
   * sends {@link notifyOwnPasswordChanged} after releasing it.
   */
  public async changeOwnPassword(user: UserAccount, password: string, options: ChangePasswordOptions): Promise<void> {
    await this.assertPolicyAllows(user, password);
    await this.authService.changePassword(user, password, options);
  }

  /** Sends the notice in the background: the password did change, so a slow or failing mail server is only logged. */
  public notifyOwnPasswordChanged(user: UserAccount): void {
    void this.authService
      .notifyPasswordChanged(user)
      .catch((error: Error) =>
        this.logger.error(
          `Could not send the password change notice to user ${user.id}`,
          stackWithoutAddress(error, user.email),
        ),
      );
  }

  /**
   * Replaces the password while no sign-in of the account is being checked: one that is still comparing the old
   * password would otherwise open a session after the others have ended. A sign-in opens its session just after it
   * released the lock; hashing the new password inside the lock leaves it the time to do so before the sessions end.
   */
  private async replacePassword(user: UserAccount, password: string, onReplaced?: () => Promise<void>): Promise<void> {
    await this.bruteForce.runAccountAttempt(user.id, () =>
      this.authService.changePassword(user, password, { onReplaced }),
    );
  }

  private async assertPolicyAllows(user: UserAccount, password: string): Promise<void> {
    const policyResult = await this.passwordPolicyService.validate(
      password,
      { username: user.username, email: user.email },
      { userIdForHistory: user.id, role: await this.passwordPolicyService.resolveRole(user) },
    );
    if (!policyResult.ok) {
      throw new PasswordPolicyViolationException(policyResult.errors);
    }
  }
}
