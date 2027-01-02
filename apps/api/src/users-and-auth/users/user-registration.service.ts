import { AuthenticationType, type UserRecord } from '@attraccess/application-models';

import { Inject, Injectable, Logger } from '@nestjs/common';

import type { TransactionContext } from '../../database/transaction-context';

import { EmailService } from '../../email/email.service';

import {
  AuthService,
  UserEmailInvalidVerificationTokenException,
  UserEmailVerificationTokenExpiredException,
} from '../auth/auth.service';

import { PasswordPolicyViolationException } from '../password-policy/password-policy.errors';

import { PasswordPolicyService } from '../password-policy/password-policy.service';

import { AcceptInvitationDto } from './dtos/acceptInvitation.dto';

import { CreateUserDto } from './dtos/createUser.dto';

import { MailRequestLimitService, type MailboxUnit } from '../rate-limiting/mail-request-limit.service';

import { MailboxLimitReachedException } from '../rate-limiting/exceptions';

import { BackgroundMailRequests, stackWithoutAddress } from './background-mail-requests';

import { assertMailConfigured, mapEmailSendError } from './email-send-error.util';

import { SignupDomainService } from './signup-domain.service';

import { UsersService } from './users.service';

import { identityAuditEvent } from '../../audit/policies/identity';

import { AUDIT_RECORDER, AuditOrigin, AuditRecorder, SYSTEM_AUDIT_ACTOR } from '../../audit/recorder/audit-event';

@Injectable()
export class UserRegistrationService {
  constructor(
    protected readonly usersService: UsersService,
    protected readonly authService: AuthService,
    protected readonly emailService: EmailService,
    protected readonly passwordPolicyService: PasswordPolicyService,
    protected readonly signupDomainService: SignupDomainService,
    @Inject(AUDIT_RECORDER) protected readonly audit: AuditRecorder,
    protected readonly mailLimits: MailRequestLimitService,
  ) {}

  protected readonly logger = new Logger(UserRegistrationService.name);

  readonly mailRequests = new BackgroundMailRequests(this.logger);

  protected firstTimeSetupOverwriteLock = Promise.resolve();

  /** Registers an account (self-signup or by an administrator) and audits it; `request` is the signup request. */
  public async createOne(body: CreateUserDto, locale?: string, request?: AuditOrigin['request']): Promise<UserRecord> {
    this.logger.debug(`Creating new user with username: ${body.username} and email: ${body.email}`);

    await this.signupDomainService.assertEmailDomainAllowed(body.email);

    const policyResult = await this.passwordPolicyService.validate(body.password, {
      username: body.username,
      email: body.email,
    });
    if (!policyResult.ok) {
      throw new PasswordPolicyViolationException(policyResult.errors);
    }

    await assertMailConfigured(this.emailService);

    const hashedPassword =
      body.strategy === AuthenticationType.LOCAL_PASSWORD
        ? await this.authService.hashPassword(body.password)
        : undefined;

    const register = () => this.registerUser(body, locale, hashedPassword, body.overwriteFirstTimeAdmin);
    const user = body.overwriteFirstTimeAdmin ? await this.withFirstTimeSetupOverwriteLock(register) : await register();
    // Recorded without an actor: the request is anonymous or the new account is its own subject.
    await this.audit.record(
      identityAuditEvent('user_created', { actor: SYSTEM_AUDIT_ACTOR, request }, { id: user.id }),
    );
    return user;
  }

  public async verifyEmail(email: string, token: string): Promise<void> {
    this.logger.debug(`Verifying email for: ${email}`);
    await this.authService.verifyEmail(email, token);
    this.mailLimits.forget('verification', email);
    this.logger.debug(`Email verified successfully for: ${email}`);
  }

  /** Answers everyone the same, like {@link UserPasswordService.requestPasswordReset}. */
  public async resendVerificationEmail(email: string): Promise<void> {
    await assertMailConfigured(this.emailService);
    void this.mailRequests.start('Resend verification request', email, () => this.sendVerificationAgain(email));
  }

  private async sendVerificationAgain(email: string): Promise<void> {
    const user = await this.usersService.findOne({ email });
    if (!user || user.isEmailVerified) {
      this.logger.debug('Verification email requested for an address without an unverified account');
      return;
    }

    try {
      // Counted before the token is created: over the limit the newest link keeps working.
      await this.mailLimits.countMail('verification', user.email, async () => {
        const verificationToken = await this.authService.generateEmailVerificationToken(user);
        await this.emailService.sendVerificationEmail(user, verificationToken);
        this.logger.debug(`Verification email resent to user ID: ${user.id}`);
      });
    } catch (error) {
      if (error instanceof MailboxLimitReachedException) return;
      this.logger.error(
        `Could not resend the verification email to user ID: ${user.id}`,
        stackWithoutAddress(error, user.email),
      );
    }
  }

  /** The account an invitation link belongs to. Changes nothing and leaves the link usable. */
  public async checkInvitation(email: string, token: string): Promise<UserRecord> {
    try {
      return await this.inviteeOf(email, token);
    } catch (error) {
      // One answer for every link that does not work.
      if (error instanceof UserEmailVerificationTokenExpiredException) {
        throw new UserEmailInvalidVerificationTokenException();
      }
      throw error;
    }
  }

  private async inviteeOf(email: string, token: string): Promise<UserRecord> {
    const invitee = await this.authService.checkEmailVerificationToken(email, token);
    // A password set through "Forgot password?" meanwhile must not be replaced from here, and adding a second one fails.
    if (await this.authService.hasLocalPassword(invitee.id)) {
      throw new UserEmailInvalidVerificationTokenException();
    }
    return invitee;
  }

  public async acceptInvitation(body: AcceptInvitationDto): Promise<UserRecord> {
    this.logger.debug(`Accepting invitation for: ${body.email}`);

    // Token first: the policy answer must only reach the holder of a valid link. Nothing is written until the password
    // passes, so a refused one leaves the link usable.
    const invitee = await this.inviteeOf(body.email, body.token);

    const policyResult = await this.passwordPolicyService.validate(
      body.password,
      { username: invitee.username, email: invitee.email },
      { role: await this.passwordPolicyService.resolveRole(invitee) },
    );
    if (!policyResult.ok) {
      throw new PasswordPolicyViolationException(policyResult.errors);
    }

    // Refused when the token was consumed or replaced while the password was checked.
    await this.authService.consumeEmailVerificationToken(invitee);
    const user = await this.usersService.findOne({ id: invitee.id });

    await this.authService.addAuthenticationDetails(user.id, {
      type: AuthenticationType.LOCAL_PASSWORD,
      details: {
        password: body.password,
      },
    });
    this.mailLimits.forget('verification', user.email);
    this.logger.debug(`Invitation accepted successfully for: ${body.email}`);
    return user;
  }

  protected async registerUser(
    body: CreateUserDto,
    locale: string | undefined,
    hashedPassword: string | undefined,
    overwriteFirstTimeAdmin: boolean | undefined,
  ): Promise<UserRecord> {
    let existingAdmin: UserRecord | undefined;

    let unit: MailboxUnit | undefined;
    const giveBackMail = () => {
      if (unit) this.mailLimits.giveBack(unit);
    };

    const createAccount = async (manager: TransactionContext) => {
      existingAdmin = overwriteFirstTimeAdmin
        ? await this.usersService.releaseFirstTimeSetupAdminIdentifiers(manager)
        : undefined;
      const user = await this.usersService.createOne(
        {
          username: body.username,
          firstName: body.firstName,
          lastName: body.lastName,
          email: body.email,
          externalIdentifier: null,
          locale,
          isFirstTimeSetupAdmin: !!existingAdmin,
        },
        manager,
        { excludedUserIdFromLicenseUsage: existingAdmin?.id },
      );
      this.logger.debug(`User created with ID: ${user.id}`);
      // Only now is it sure that the address is free and gets a mail. Over the limit this throws and nothing is kept.
      // `??=`: a database retry may run this again and must not count twice.
      unit ??= this.mailLimits.takeMail('verification', user.email);

      this.logger.debug(`Adding authentication details for user ID: ${user.id}, strategy: ${body.strategy}`);
      const authenticationDetails = await this.authService.addAuthenticationDetails(
        user.id,
        {
          type: body.strategy,
          details: {
            password: body.password,
          },
        },
        manager,
        hashedPassword,
      );
      this.logger.debug(`Authentication details added with ID: ${authenticationDetails.id}`);

      this.logger.debug(`Generating email verification token for user ID: ${user.id}`);
      const verificationToken = await this.authService.generateEmailVerificationToken(user, manager);
      return { user, verificationToken };
    };
    const { user, verificationToken } = await this.usersService
      .withTransaction(createAccount)
      .catch((error: unknown) => {
        giveBackMail();
        throw error;
      });

    try {
      this.logger.debug(`Sending verification email to user ID: ${user.id}`);
      await this.emailService.sendVerificationEmail(user, verificationToken);
      this.logger.debug(`Verification email sent to user ID: ${user.id}`);
    } catch (error) {
      giveBackMail();
      this.logger.error(
        `Error sending verification email for user ID: ${user.id}`,
        stackWithoutAddress(error, user.email),
      );
      if (await this.takeBackRegistration(user, existingAdmin)) throw mapEmailSendError(error);
      // The mail arrived although the mail server reported a failure, and the account is in use.
      this.logger.warn(`Keeping user ID: ${user.id}, which is in use`);
    }

    if (existingAdmin) {
      this.logger.debug(`Overwriting first-time-setup admin with ID: ${existingAdmin.id}`);
      try {
        await this.usersService.deleteOne(existingAdmin.id);
      } catch (error) {
        if (await this.takeBackRegistration(user, existingAdmin)) throw error;
        this.logger.error(
          `Keeping user ID: ${user.id}, which is in use, although user ID: ${existingAdmin.id} could not be deleted`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }

    this.usersService.recordCreatedUser(user);
    this.logger.debug(`User creation completed successfully for ID: ${user.id}`);
    return user;
  }

  /** Undoes a registration that could not be completed. False when the account stays, because it is in use by now. */
  private async takeBackRegistration(user: UserRecord, existingAdmin: UserRecord | undefined): Promise<boolean> {
    try {
      return existingAdmin
        ? await this.usersService.rollbackFirstTimeSetupAdminReplacement(user, existingAdmin)
        : await this.usersService.rollbackFailedRegistration(user);
    } catch (rollbackError) {
      this.logger.error(
        `Error rolling back failed registration for user ID: ${user.id}`,
        rollbackError instanceof Error ? rollbackError.stack : String(rollbackError),
      );
      throw rollbackError;
    }
  }

  protected async withFirstTimeSetupOverwriteLock<T>(handler: () => Promise<T>): Promise<T> {
    const previous = this.firstTimeSetupOverwriteLock;
    let release!: () => void;
    this.firstTimeSetupOverwriteLock = new Promise((resolve) => {
      release = resolve;
    });

    await previous;
    try {
      return await handler();
    } finally {
      release();
    }
  }
}
