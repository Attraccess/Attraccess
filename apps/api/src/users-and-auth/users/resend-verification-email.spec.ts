import { MailRequestLimitService } from '../rate-limiting/mail-request-limit.service';
import { AUDIT_RECORDER } from '../../audit/recorder/audit-event';
import { Test, TestingModule } from '@nestjs/testing';
import { UserRegistrationService } from './user-registration.service';
import { UsersService } from './users.service';
import { AuthService } from '../auth/auth.service';
import { EmailService } from '../../email/email.service';
import { SignupDomainService } from './signup-domain.service';
import { PasswordPolicyService } from '../password-policy/password-policy.service';
import { BadRequestException, Logger } from '@nestjs/common';
import type { UserAccount as User } from '@attraccess/application-models';

describe('UserRegistrationService – resendVerificationEmail', () => {
  let service: UserRegistrationService;

  const usersService = {
    findOne: jest.fn(),
  };

  const authService = {
    generateEmailVerificationToken: jest.fn(),
  };

  const emailService = {
    sendVerificationEmail: jest.fn(),
    assertSmtpConfigured: jest.fn(),
  };

  /** The request is answered first; this waits for the work behind it. */
  const resend = async (email: string) => {
    await service.resendVerificationEmail(email);
    await service.mailRequests.settled();
  };

  beforeEach(async () => {
    jest.resetAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        { provide: AUDIT_RECORDER, useValue: { record: jest.fn() } },
        UserRegistrationService,
        MailRequestLimitService,
        { provide: UsersService, useValue: usersService },
        { provide: AuthService, useValue: authService },
        { provide: EmailService, useValue: emailService },
        { provide: SignupDomainService, useValue: { assertEmailDomainAllowed: jest.fn() } },
        {
          provide: PasswordPolicyService,
          useValue: {
            validate: jest.fn(async () => ({ ok: true, errors: [], zxcvbn: { score: 4, required: 3 } })),
            resolveRole: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<UserRegistrationService>(UserRegistrationService);
  });

  it('should resolve when no user exists with the given email', async () => {
    usersService.findOne.mockResolvedValue(null);

    await expect(resend('nonexistent@example.com')).resolves.toBeUndefined();

    expect(usersService.findOne).toHaveBeenCalledWith({ email: 'nonexistent@example.com' });
    expect(authService.generateEmailVerificationToken).not.toHaveBeenCalled();
    expect(emailService.sendVerificationEmail).not.toHaveBeenCalled();
  });

  it('should resolve when user email is already verified (no email sent)', async () => {
    const verifiedUser: Partial<User> = {
      id: 1,
      email: 'verified@example.com',
      isEmailVerified: true,
    };
    usersService.findOne.mockResolvedValue(verifiedUser);

    await expect(resend('verified@example.com')).resolves.toBeUndefined();

    expect(authService.generateEmailVerificationToken).not.toHaveBeenCalled();
    expect(emailService.sendVerificationEmail).not.toHaveBeenCalled();
  });

  it('should generate a new token and send verification email for unverified user', async () => {
    const unverifiedUser: Partial<User> = {
      id: 2,
      email: 'unverified@example.com',
      isEmailVerified: false,
    };
    usersService.findOne.mockResolvedValue(unverifiedUser);
    authService.generateEmailVerificationToken.mockResolvedValue('new-token-123');
    emailService.sendVerificationEmail.mockResolvedValue(undefined);

    await resend('unverified@example.com');

    expect(usersService.findOne).toHaveBeenCalledWith({ email: 'unverified@example.com' });
    expect(authService.generateEmailVerificationToken).toHaveBeenCalledWith(unverifiedUser);
    expect(emailService.sendVerificationEmail).toHaveBeenCalledWith(unverifiedUser, 'new-token-123');
  });

  it.each([
    ['the mail server refuses the connection', { code: 'ECONNREFUSED' }],
    ['anything else goes wrong', new Error('550 no such user FAIL@example.com')],
  ])('answers as usual when %s, gives the mail back and logs no address', async (_label, failure) => {
    usersService.findOne.mockResolvedValue({ id: 3, email: 'fail@example.com', isEmailVerified: false });
    authService.generateEmailVerificationToken.mockResolvedValue('token');
    emailService.sendVerificationEmail.mockRejectedValue(failure);
    const errorLog = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    for (let i = 0; i < 7; i += 1) await expect(resend('fail@example.com')).resolves.toBeUndefined();

    expect(emailService.sendVerificationEmail).toHaveBeenCalledTimes(7);
    expect(errorLog).toHaveBeenCalledWith(
      'Could not resend the verification email to user ID: 3',
      expect.not.stringMatching(/fail@example\.com/i),
    );
  });

  it('gives the mail back when the token cannot be created', async () => {
    usersService.findOne.mockResolvedValue({ id: 7, email: 'token-error@example.com', isEmailVerified: false });
    authService.generateEmailVerificationToken.mockRejectedValue(new Error('Token generation failed'));
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    for (let i = 0; i < 7; i += 1) await resend('token-error@example.com');

    expect(authService.generateEmailVerificationToken).toHaveBeenCalledTimes(7);
    expect(emailService.sendVerificationEmail).not.toHaveBeenCalled();
  });

  it('logs a failed lookup instead of answering differently', async () => {
    usersService.findOne.mockRejectedValue(new Error('database gone'));
    const errorLog = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    await expect(resend('any@example.com')).resolves.toBeUndefined();

    expect(errorLog).toHaveBeenCalledWith(
      'Resend verification request failed',
      expect.stringContaining('database gone'),
    );
  });

  it('refuses everyone alike while mail is not configured, before looking at the account', async () => {
    emailService.assertSmtpConfigured.mockRejectedValue(new Error('SMTP configuration not set'));

    await expect(resend('any@example.com')).rejects.toThrow(BadRequestException);

    expect(usersService.findOne).not.toHaveBeenCalled();
  });

  it('should call findOne with the exact email passed in', async () => {
    usersService.findOne.mockResolvedValue(null);

    await resend('UPPER@CASE.COM');

    expect(usersService.findOne).toHaveBeenCalledWith({ email: 'UPPER@CASE.COM' });
  });
});
