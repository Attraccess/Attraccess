import { ForbiddenException, Inject, Injectable, Logger } from '@nestjs/common';
import type { UserRecord } from '@attraccess/application-models';
import { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { UsersService } from './users.service';
import { AuthService } from '../auth/auth.service';
import { EmailService } from '../../email/email.service';
import { TokenHashService } from '../../encryption/token-hash.service';
import { PasswordPolicyService } from '../password-policy/password-policy.service';
import { PasswordPolicyViolationException } from '../password-policy/password-policy.errors';
import { UserNotFoundException } from '../../exceptions/user.notFound.exception';
import { MailRequestLimitService, type MailboxUnit } from '../rate-limiting/mail-request-limit.service';
import { MailboxLimitReachedException } from '../rate-limiting/exceptions';
import { BackgroundMailRequests, stackWithoutAddress } from './background-mail-requests';
import { assertMailConfigured } from './email-send-error.util';
import { ChangePasswordDto } from './dtos/changePassword.dto';
import { SetUserPasswordDto } from './dtos/setUserPassword.dto';
import { RecoveryNoticesService } from '../auth/two-factor-recovery/recovery-notices.service';
import { RECOVERY_CHAIN_BLOCK_MS } from '../auth/two-factor-recovery/recovery-constants';
import {
  TWO_FACTOR_RECOVERY_STORE,
  type TwoFactorRecoveryStore,
} from '../auth/two-factor-recovery/two-factor-recovery-store.port';

/**
 * Password reset request, reset-token redemption and admin/self password set.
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
    this.mailRequests.start('Password reset request', email, () => this.sendPasswordReset(email));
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
    let unit: MailboxUnit;
    try {
      // Before the token is created: over the limit the newest link keeps working.
      unit = this.mailLimits.takeMail('passwordReset', user.email);
    } catch (error) {
      if (error instanceof MailboxLimitReachedException) return;
      throw error;
    }

    try {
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
    } catch (error) {
      this.mailLimits.giveBack(unit);
      this.logger.error(
        `Could not send the password reset email to user ID: ${user.id}`,
        stackWithoutAddress(error, user.email),
      );
    }
  }

  public async changePasswordViaResetToken(userId: number, body: ChangePasswordDto): Promise<void> {
    this.logger.debug(`Changing password for user ID: ${userId}`);

    const user = await this.usersService.findOne({ id: userId });
    if (!user) {
      this.logger.debug(`User not found with ID: ${userId}`);
      throw new UserNotFoundException(userId);
    }

    const isSSOUser = await this.usersService.isSSOUser(userId);
    if (isSSOUser) {
      throw new ForbiddenException('You cannot reset the password of an SSO user');
    }

    const expected = this.tokenHashService.hashToken(body.token);
    if (user.passwordResetToken !== expected && user.passwordResetToken !== body.token) {
      this.logger.debug(`Invalid token for user ID: ${userId}`);
      throw new ForbiddenException('Invalid token');
    }

    if (!user.passwordResetTokenExpiresAt || user.passwordResetTokenExpiresAt < new Date()) {
      this.logger.debug(`Expired reset token for user ID: ${userId}`);
      throw new ForbiddenException('Invalid token');
    }

    // Checked only after the token: before it, the answer would tell anyone which accounts were recently recovered.
    if (await this.resetBlockedUntil(userId)) {
      throw new ForbiddenException('PasswordResetBlockedAfterTwoFactorRecovery');
    }

    const policyResult = await this.passwordPolicyService.validate(
      body.password,
      { username: user.username, email: user.email },
      { userIdForHistory: user.id, role: await this.passwordPolicyService.resolveRole(user) },
    );
    if (!policyResult.ok) {
      throw new PasswordPolicyViolationException(policyResult.errors);
    }

    // Consume the token before changing the password: changePassword sends a notification email afterwards, and a
    // failed send must not leave the link usable again.
    // The consumption is a single conditional write, so exactly one of any number of concurrent requests with the
    // same token gets to change the password.
    if (!(await this.usersService.consumePasswordResetToken(userId, user.passwordResetToken))) {
      this.logger.debug(`Reset token of user ID ${userId} was already consumed`);
      throw new ForbiddenException('Invalid token');
    }

    // Recorded before the password changes: changePassword sends an email afterwards and a failed send must not
    // leave a reset by email unrecorded, which would let an administrator recovery follow it without the 7-day wait.
    await this.recoveryStore.markPasswordResetByEmail(userId, new Date());
    this.mailLimits.forget('passwordReset', user.email);
    await this.authService.changePassword(user, body.password);
  }

  public async setUserPassword(
    id: number,
    body: SetUserPasswordDto,
    requestUser: UserRecord | AuthenticatedUser,
  ): Promise<void> {
    this.logger.debug(`Setting password for user ID: ${id}, by user ID: ${requestUser.id}`);

    // Prevent users from updating their own password through this endpoint
    if (requestUser.id !== id && !(requestUser as AuthenticatedUser).effectivePermissions?.has('users.update')) {
      this.logger.warn(`User ${id} attempted to change password of another user without permission`);
      throw new ForbiddenException('You cannot change password of another user without permission');
    }

    const user = await this.usersService.findOne({ id });
    if (!user) {
      this.logger.debug(`User not found with ID: ${id}`);
      throw new UserNotFoundException(id);
    }

    const policyResult = await this.passwordPolicyService.validate(
      body.password,
      { username: user.username, email: user.email },
      { userIdForHistory: user.id, role: await this.passwordPolicyService.resolveRole(user) },
    );
    if (!policyResult.ok) {
      throw new PasswordPolicyViolationException(policyResult.errors);
    }

    // A password an administrator set is no proof that the person is who they say (ATT-1471): for 7 days a two-factor
    // recovery of this user needs the method in person. Recorded before the change: changePassword sends an email
    // afterwards, and a failed send must not leave the password changed but unrecorded.
    if (requestUser.id !== id) await this.recoveryStore.markPasswordSetByAdmin(id, new Date());
    await this.authService.changePassword(user, body.password);

    this.logger.debug(`Password successfully updated for user ID: ${id}`);
  }
}
