import { AuthenticationType, type UserRecord } from '@attraccess/application-models';
import { ForbiddenException, Inject, Injectable, Logger } from '@nestjs/common';
import { identityAuditEvent } from '../../audit/policies/identity';
import { AUDIT_RECORDER, AuditOrigin, AuditRecorder } from '../../audit/recorder/audit-event';
import { EmailService } from '../../email/email.service';
import { AuthService } from '../auth/auth.service';
import { UnknownUserOrPasswordException } from '../auth/errors/unknownUserOrPassword.exception';
import { UserDisabledException } from '../auth/errors/userDisabled.exception';
import { TwoFactorService } from '../auth/two-factor.service';
import { BruteForceProtectionService } from '../rate-limiting/brute-force.service';
import { MailRequestLimitService } from '../rate-limiting/mail-request-limit.service';
import { AccountCredentialsDto } from './dtos/accountCredentials.dto';
import { ChangeUnverifiedEmailDto } from './dtos/changeUnverifiedEmail.dto';
import { assertMailConfigured, mapEmailSendError } from './email-send-error.util';
import { SignupDomainService } from './signup-domain.service';
import { UsersService } from './users.service';

type UnverifiedAccountAction = 'unverified_email_changed' | 'verification_email_resent';

/**
 * Lets someone who cannot sign in yet redirect the activation link or get it again. The account is proven by its local
 * password, so this is a second credential check and is throttled like sign-in.
 */
@Injectable()
export class UnverifiedEmailChangeService {
  private readonly logger = new Logger(UnverifiedEmailChangeService.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly authService: AuthService,
    private readonly emailService: EmailService,
    private readonly signupDomainService: SignupDomainService,
    private readonly bruteForce: BruteForceProtectionService,
    private readonly twoFactorService: TwoFactorService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    private readonly mailLimits: MailRequestLimitService,
  ) {}

  public async changeUnverifiedEmail(body: ChangeUnverifiedEmailDto, request?: AuditOrigin['request']): Promise<void> {
    await this.withProvenAccount(body, 'unverified_email_changed', request, async (user) => {
      // The password alone must not move the recovery address of an account a second factor protects (e.g. one
      // whose owner changed a verified address and has not opened the new link yet).
      if ((await this.twoFactorService.getStatus(user)).enabled) {
        throw new ForbiddenException('UnverifiedEmailChangeNotAllowed');
      }

      await this.signupDomainService.assertEmailDomainAllowed(body.newEmail);

      try {
        if (user.email.trim().toLowerCase() === body.newEmail.trim().toLowerCase()) {
          // Nothing to change: the user wants the link again, so send a fresh one.
          await this.sendLink(user);
          await this.recordSuccess('verification_email_resent', user.id, request);
          return;
        }
        await this.usersService.changeEmail(user.id, body.newEmail, { id: user.id });
      } catch (error) {
        throw this.toClientError(user.id, error);
      }

      await this.recordSuccess('unverified_email_changed', user.id, request);
    });
  }

  /**
   * Sends the link again to the stored address, which stays unknown to the caller. Nothing changes, so an account with a
   * second factor may ask for it too.
   */
  public async resendVerificationEmail(body: AccountCredentialsDto, request?: AuditOrigin['request']): Promise<void> {
    await assertMailConfigured(this.emailService);
    await this.withProvenAccount(body, 'verification_email_resent', request, async (user) => {
      try {
        await this.sendLink(user);
      } catch (error) {
        throw this.toClientError(user.id, error);
      }
      await this.recordSuccess('verification_email_resent', user.id, request);
    });
  }

  /** Runs `action` for the unverified account these credentials prove, with the lockout and failures of a sign-in. */
  private async withProvenAccount(
    credentials: AccountCredentialsDto,
    auditAction: UnverifiedAccountAction,
    request: AuditOrigin['request'],
    action: (user: UserRecord) => Promise<void>,
  ): Promise<void> {
    const found = await this.usersService.findByLoginIdentifier(credentials.identifier);
    if (!found) {
      throw new UnknownUserOrPasswordException();
    }

    await this.bruteForce.runAccountAttempt(found.id, async () => {
      // Re-read inside the per-account lock: an earlier attempt or a verification may have changed the account.
      const user = await this.usersService.findOne({ id: found.id });
      if (!user) {
        throw new UnknownUserOrPasswordException();
      }
      await this.bruteForce.assertAccountAllowed(user);

      const isValid = await this.authService.validateAuthenticationDetails(user.id, {
        type: AuthenticationType.LOCAL_PASSWORD,
        details: { password: credentials.password },
      });
      if (!isValid) {
        await this.bruteForce.recordAccountFailure(user.id);
        await this.audit.record(
          identityAuditEvent(
            auditAction,
            { actor: { id: null, authenticationMethod: null }, request },
            { id: user.id },
            { reason: 'invalid_credentials' },
            'failed',
          ),
        );
        throw new UnknownUserOrPasswordException();
      }

      if (user.isEmailVerified) {
        throw new ForbiddenException('EmailAlreadyVerified');
      }
      // Neither link would help: a disabled account cannot sign in with a confirmed address either.
      if (user.isDisabled) {
        throw new UserDisabledException();
      }
      await action(user);
    });
  }

  private async sendLink(user: UserRecord): Promise<void> {
    // Counted before the token is created: over the limit the newest link keeps working.
    await this.mailLimits.countMail('verification', user.email, async () => {
      const token = await this.authService.generateEmailVerificationToken(user);
      await this.emailService.sendVerificationEmail(user, token);
    });
  }

  private async recordSuccess(
    action: UnverifiedAccountAction,
    userId: number,
    request: AuditOrigin['request'],
  ): Promise<void> {
    await this.audit.record(
      identityAuditEvent(action, { actor: { id: userId, authenticationMethod: null }, request }, { id: userId }),
    );
  }

  /** Maps mail failures as registration does (503, or 400 without SMTP); user errors such as a taken address pass. */
  private toClientError(userId: number, error: unknown): unknown {
    try {
      mapEmailSendError(error);
    } catch (mapped) {
      if (mapped !== error) {
        this.logger.error(
          `Could not send the verification email for user ID: ${userId}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
      return mapped;
    }
  }
}
