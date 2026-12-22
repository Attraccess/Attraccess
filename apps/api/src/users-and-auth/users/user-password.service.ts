import { ForbiddenException, Inject, Injectable, Logger } from '@nestjs/common';
import type { UserAccount } from '@attraccess/application-models';
import { UsersService } from './users.service';
import { AuthService } from '../auth/auth.service';
import { EmailService } from '../../email/email.service';
import { TokenHashService } from '../../encryption/token-hash.service';
import { PasswordPolicyService } from '../password-policy/password-policy.service';
import { PasswordPolicyViolationException } from '../password-policy/password-policy.errors';
import { UserNotFoundException } from '../../exceptions/user.notFound.exception';
import { ChangePasswordDto } from './dtos/changePassword.dto';
import { SetUserPasswordDto } from './dtos/setUserPassword.dto';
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

  constructor(
    private readonly usersService: UsersService,
    private readonly authService: AuthService,
    private readonly emailService: EmailService,
    private readonly tokenHashService: TokenHashService,
    private readonly passwordPolicyService: PasswordPolicyService,
    @Inject(TWO_FACTOR_RECOVERY_STORE) private readonly recoveryStore: TwoFactorRecoveryStore,
    private readonly recoveryNotices: RecoveryNoticesService,
  ) {}

  /** The end of the 7 days after an administrator recovered the user's two-factor sign-in, or null. */
  private async resetBlockedUntil(userId: number): Promise<Date | null> {
    const { adminCodeIssuedAt } = await this.recoveryStore.getUserState(userId);
    if (!adminCodeIssuedAt) return null;
    const until = new Date(adminCodeIssuedAt.getTime() + RECOVERY_CHAIN_BLOCK_MS);
    return until > new Date() ? until : null;
  }

  public async requestPasswordReset(email: string): Promise<void> {
    this.logger.debug(`Resetting password for: ${email}`);

    const user = await this.usersService.findOne({ email });
    if (!user) {
      this.logger.debug(`No user found with email: ${email}`);
      return;
    }

    // Email must not undo what an administrator just did: for 7 days after a two-factor recovery no reset link is
    // sent. The answer to the request stays the same, so it reveals nothing about the account.
    const blockedUntil = await this.resetBlockedUntil(user.id);
    if (blockedUntil && !(await this.usersService.isSSOUser(user.id))) {
      await this.recoveryNotices.passwordResetBlocked(user, blockedUntil);
      return;
    }

    const token = await this.authService.generatePasswordResetToken(email);
    if (!token) {
      this.logger.debug(`No user found with email: ${email}`);
      return;
    }

    const isSSOUser = await this.usersService.isSSOUser(user.id);
    if (isSSOUser) {
      throw new ForbiddenException('You cannot reset the password of an SSO user');
    }

    await this.emailService.sendPasswordResetEmail(user, token);
    this.logger.debug(`Password reset e-mail sent to: ${email}`);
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

    await this.assertPolicyAllows(user, body.password);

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
    await this.authService.changePassword(user, body.password);
  }

  /** Sets another user's password on behalf of an administrator, whose rights the caller has checked. */
  public async setUserPassword(id: number, body: SetUserPasswordDto): Promise<void> {
    const user = await this.usersService.findOne({ id });
    if (!user) {
      this.logger.debug(`User not found with ID: ${id}`);
      throw new UserNotFoundException(id);
    }
    await this.assertPolicyAllows(user, body.password);

    // A password an administrator set is no proof that the person is who they say (ATT-1471): for 7 days a two-factor
    // recovery of this user needs the method in person. Recorded before the change: changePassword sends an email
    // afterwards, and a failed send must not leave the password changed but unrecorded.
    await this.recoveryStore.markPasswordSetByAdmin(id, new Date());
    await this.authService.changePassword(user, body.password);

    this.logger.debug(`Password successfully updated for user ID: ${id}`);
  }

  /** Replaces the password of a user who has just proven the old one; `keepSessionId` stays signed in. */
  public async changeOwnPassword(user: UserAccount, password: string, keepSessionId?: string): Promise<void> {
    await this.assertPolicyAllows(user, password);
    await this.authService.changePassword(user, password, { keepSessionId, tolerateEmailFailure: true });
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
