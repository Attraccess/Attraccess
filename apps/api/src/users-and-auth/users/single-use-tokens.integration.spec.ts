import { MailRequestLimitService } from '../rate-limiting/mail-request-limit.service';
import { createMock } from '@golevelup/ts-jest';
import { inspect } from 'node:util';
import { ForbiddenException, Logger } from '@nestjs/common';
import {
  AuthenticationDetail,
  PasswordHistory,
  PasswordPolicy,
  PasswordPolicyOverride,
  SSOProvider,
  TwoFactorAdminCode,
  TwoFactorIdentityCheck,
  TwoFactorRecoveryCode,
  TwoFactorRecoveryRequest,
  TwoFactorUserState,
  User,
} from '@attraccess/database-entities';
import { AuthenticationType, PasswordPolicyRole, SSOProviderType } from '@attraccess/application-models';
import { DataSource } from 'typeorm';
import { TypeOrmCredentialStore } from '../../database/adapters/auth/typeorm-credential.store';
import { TypeOrmPasswordPolicyStore } from '../../database/adapters/auth/typeorm-password-policy.store';
import { TypeOrmTwoFactorRecoveryStore } from '../../database/adapters/auth/typeorm-two-factor-recovery.store';
import { BruteForceProtectionService } from '../rate-limiting/brute-force.service';
import { RecoveryNoticesService } from '../auth/two-factor-recovery/recovery-notices.service';
import { unitOfWorkFor } from '../../database/adapters/shared-unit-of-work';
import { TransactionContextResolver } from '../../database/adapters/transaction-context';
import {
  closeTestDataSource,
  createTestDatabaseLocation,
  createTestDataSource,
  type TestDatabaseLocation,
} from '../../test-utils/test-database';
import { EmailService } from '../../email/email.service';
import { TokenHashService } from '../../encryption/token-hash.service';
import { licenseStub } from '../../license/license-stub.test-fixture';
import { LicenseService } from '../../license/license.service';
import { MetricsService } from '../../metrics/metrics.service';
import { SessionService } from '../auth/session.service';
import {
  AuthService,
  UserEmailInvalidVerificationTokenException,
  UserEmailVerificationTokenExpiredException,
} from '../auth/auth.service';
import { HibpClient } from '../password-policy/hibp.client';
import { PasswordPolicyViolationException } from '../password-policy/password-policy.errors';
import { PasswordPolicyService } from '../password-policy/password-policy.service';
import { ZxcvbnService } from '../password-policy/zxcvbn.service';
import { RbacService } from '../rbac/rbac.service';
import { composeUsersService } from './fixtures/compose.test-fixture';
import { SignupDomainService } from './signup-domain.service';
import { UserPasswordService } from './user-password.service';
import { UserRegistrationService } from './user-registration.service';
import { UsersService } from './users.service';

const INITIAL_PASSWORD = 'Initial-Hummingbird-9!plate';
const FIRST_RESET_PASSWORD = 'Tr0ub4dor-Hummingbird-9!plate';
const SECOND_RESET_PASSWORD = 'Diff3rent-Hummingbird-9!plate';
const TOO_SHORT_PASSWORD = 'a1!';

/** One application stack (services and stores) on its own connection to the database. */
function buildStack(
  db: DataSource,
  permissionsOf: (userId: number) => string[] = () => [],
  license: LicenseService = createMock<LicenseService>(),
) {
  const rbac = createMock<RbacService>({
    getEffectivePermissions: async (userId: number) => new Set<string>(permissionsOf(userId)),
    isLastAdministrator: async () => false,
  });
  const emailService = createMock<EmailService>();
  const tokenHash = new TokenHashService({
    get: () => ({ MAIN_SECRET: 'single-use-token-secret' }),
  } as never);
  const users = composeUsersService(
    db.getRepository(User),
    undefined,
    undefined,
    undefined,
    license,
    emailService,
    db,
    tokenHash,
    createMock<MetricsService>(),
    rbac,
    undefined,
  );
  const unitOfWork = unitOfWorkFor(db);
  const credentials = new TypeOrmCredentialStore(
    db.getRepository(AuthenticationDetail),
    new TransactionContextResolver(db, unitOfWork),
  );
  const passwordPolicy = new PasswordPolicyService(
    new TypeOrmPasswordPolicyStore(
      db.getRepository(PasswordPolicy),
      db.getRepository(PasswordPolicyOverride),
      db.getRepository(PasswordHistory),
      unitOfWork,
    ),
    credentials,
    unitOfWork,
    createMock<HibpClient>({ check: async () => ({ pwned: false, count: 0, available: true }) }),
    createMock<ZxcvbnService>({
      evaluate: () => ({ score: 4, guessesLog10: 12, crackTimesSeconds: {}, warning: '', suggestions: [] }),
    }),
    rbac,
    { record: jest.fn() },
  );
  const auth = new AuthService(
    emailService,
    credentials,
    users,
    tokenHash,
    createMock<MetricsService>(),
    passwordPolicy,
    createMock<SessionService>({ revokeAllUserSessions: async () => 0 }),
  );
  const recoveryStore = new TypeOrmTwoFactorRecoveryStore(
    db,
    db.getRepository(TwoFactorRecoveryCode),
    db.getRepository(TwoFactorAdminCode),
    db.getRepository(TwoFactorRecoveryRequest),
    db.getRepository(TwoFactorUserState),
    db.getRepository(TwoFactorIdentityCheck),
  );
  const recoveryNotices = createMock<RecoveryNoticesService>();
  const passwords = new UserPasswordService(
    users,
    auth,
    emailService,
    tokenHash,
    passwordPolicy,
    recoveryStore,
    recoveryNotices,
    new MailRequestLimitService(),
    createMock<BruteForceProtectionService>({ runAccountAttempt: async (_userId, attempt) => attempt() }),
  );
  const mailLimits = new MailRequestLimitService();
  const registration = new UserRegistrationService(
    users,
    auth,
    emailService,
    passwordPolicy,
    createMock<SignupDomainService>(),
    { record: jest.fn() },
    mailLimits,
  );
  return {
    users,
    auth,
    passwords,
    emailService,
    passwordPolicy,
    registration,
    mailLimits,
    recoveryStore,
    recoveryNotices,
  };
}

describe('single-use reset and verification tokens (integration)', () => {
  let source: DataSource;
  let database: TestDatabaseLocation;
  let users: UsersService;
  let auth: AuthService;
  let passwords: UserPasswordService;
  let emailService: EmailService;
  let stack: ReturnType<typeof buildStack>;
  let userCount = 0;

  beforeAll(async () => {
    database = await createTestDatabaseLocation();
    source = await createTestDataSource({ location: database.location });

    stack = buildStack(source);
    ({ users, auth, passwords, emailService } = stack);
    // Keep password history on so a rejected reset can be shown not to archive anything.
    await auth['passwordPolicy'].getPolicy();
    await auth['passwordPolicy'].updatePolicy({ historySize: 3, checkHIBP: false });
  }, 60_000);

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await closeTestDataSource(source);
    await database?.remove();
  });

  async function createLocalUser(): Promise<User> {
    userCount++;
    const user = await users.createOne({
      username: `single-use-${userCount}`,
      email: `single-use-${userCount}@example.test`,
      externalIdentifier: null,
    });
    await auth.addAuthenticationDetails(user.id, {
      type: AuthenticationType.LOCAL_PASSWORD,
      details: { password: INITIAL_PASSWORD },
    });
    return user;
  }

  async function invite(): Promise<{ user: User; token: string }> {
    userCount++;
    const user = await users.createOne({
      username: `invited-${userCount}`,
      email: `invited-${userCount}@example.test`,
      externalIdentifier: null,
    });
    return { user, token: await auth.generateEmailVerificationToken(user) };
  }

  const persisted = (id: number) => source.getRepository(User).findOneByOrFail({ id });

  describe('password history', () => {
    let administratorId: number;
    let member: ReturnType<typeof buildStack>;

    beforeAll(async () => {
      member = buildStack(source, (userId) => (userId === administratorId ? ['system.settings.manage'] : []));
      await member.passwordPolicy.updatePolicy({ historySize: 0 });
      await member.passwordPolicy.upsertOverride(PasswordPolicyRole.ADMIN, { historySize: 5 });
    });
    afterAll(async () => {
      await member.passwordPolicy.updatePolicy({ historySize: 3 });
      await member.passwordPolicy.deleteOverride(PasswordPolicyRole.ADMIN);
    });

    const reset = async (user: User, password: string) => {
      const token = await member.auth.generatePasswordResetToken(user.email);
      await member.passwords.changePasswordViaResetToken(user.id, { token, password });
    };

    it('applies the history size of the administrator override to an administrator', async () => {
      const administrator = await createLocalUser();
      administratorId = administrator.id;

      await reset(administrator, FIRST_RESET_PASSWORD);
      await expect(reset(administrator, INITIAL_PASSWORD)).rejects.toMatchObject({
        response: { policyErrors: [{ code: 'PASSWORD_REUSED', params: { historySize: 5 } }] },
      });

      await reset(administrator, SECOND_RESET_PASSWORD);
      await expect(reset(administrator, FIRST_RESET_PASSWORD)).rejects.toThrow();
    });

    it('applies the global history size to everybody else', async () => {
      const user = await createLocalUser();

      await reset(user, FIRST_RESET_PASSWORD);
      await reset(user, INITIAL_PASSWORD);

      expect(await historyCount(user.id)).toBe(0);
    });
  });

  const passwordMatches = (userId: number, password: string) =>
    auth.validateAuthenticationDetails(userId, {
      type: AuthenticationType.LOCAL_PASSWORD,
      details: { password },
    });

  const historyCount = (userId: number) => source.getRepository(PasswordHistory).count({ where: { userId } });

  describe('UserDirectory.updateOne', () => {
    const expiresAt = new Date('2030-01-01T00:00:00.000Z');

    it('clears reset token columns when given null', async () => {
      const user = await createLocalUser();
      await users.updateOne(user.id, { passwordResetToken: 'reset', passwordResetTokenExpiresAt: expiresAt });

      await users.updateOne(user.id, { passwordResetToken: null, passwordResetTokenExpiresAt: null });

      expect(await persisted(user.id)).toMatchObject({ passwordResetToken: null, passwordResetTokenExpiresAt: null });
    });

    it('clears verification token columns when given null', async () => {
      const user = await createLocalUser();
      await users.updateOne(user.id, { emailVerificationToken: 'verify', emailVerificationTokenExpiresAt: expiresAt });

      await users.updateOne(user.id, { emailVerificationToken: null, emailVerificationTokenExpiresAt: null });

      expect(await persisted(user.id)).toMatchObject({
        emailVerificationToken: null,
        emailVerificationTokenExpiresAt: null,
      });
    });

    it('clears the external identifier when given null', async () => {
      const user = await createLocalUser();
      await users.updateOne(user.id, { externalIdentifier: 'ext-123' });

      await users.updateOne(user.id, { externalIdentifier: null });

      expect((await persisted(user.id)).externalIdentifier).toBeNull();
    });

    it('leaves omitted and undefined columns unchanged and trims strings', async () => {
      const user = await createLocalUser();
      await users.updateOne(user.id, {
        externalIdentifier: '  ext-456  ',
        emailVerificationToken: '  verify  ',
        emailVerificationTokenExpiresAt: expiresAt,
        passwordResetToken: '  reset  ',
        passwordResetTokenExpiresAt: expiresAt,
      });

      await users.updateOne(user.id, { failedLoginAttempts: 1 });
      await users.updateOne(user.id, {
        externalIdentifier: undefined,
        emailVerificationToken: undefined,
        emailVerificationTokenExpiresAt: undefined,
        passwordResetToken: undefined,
        passwordResetTokenExpiresAt: undefined,
      });

      expect(await persisted(user.id)).toMatchObject({
        externalIdentifier: 'ext-456',
        emailVerificationToken: 'verify',
        emailVerificationTokenExpiresAt: expiresAt,
        passwordResetToken: 'reset',
        passwordResetTokenExpiresAt: expiresAt,
        failedLoginAttempts: 1,
      });
    });
  });

  describe('an SSO-linked account while the SSO module is missing', () => {
    const DAY = 24 * 3_600_000;
    const license = licenseStub();
    let linked: ReturnType<typeof buildStack>;

    beforeAll(() => {
      linked = buildStack(source, undefined, license.service);
    });
    beforeEach(() => {
      license.missing.clear();
      license.failure = undefined;
      jest.mocked(linked.emailService.sendPasswordResetEmail).mockClear();
      jest.mocked(linked.recoveryNotices.passwordResetBlocked).mockClear();
    });

    /** Signs in through SSO only, as after linking. */
    const createLinkedUser = async () => {
      userCount++;
      const user = await users.createOne({
        username: `linked-${userCount}`,
        email: `linked-${userCount}@example.test`,
        externalIdentifier: null,
      });
      const provider = await source
        .getRepository(SSOProvider)
        .save({ name: `IdP ${userCount}`, type: SSOProviderType.OIDC });
      await auth.addAuthenticationDetails(user.id, {
        type: AuthenticationType.SSO,
        details: { providerType: SSOProviderType.OIDC, providerId: provider.id, subject: `subject-${userCount}` },
      });
      return user;
    };
    /** "Forgot password?" up to the link of the email, or undefined when none was sent. */
    const requestLink = async (user: Pick<User, 'id' | 'email'>) => {
      await linked.passwords.requestPasswordReset(user.email);
      await linked.passwords.mailRequests.settled();
      return jest.mocked(linked.emailService.sendPasswordResetEmail).mock.calls.at(-1)?.[1];
    };
    const signsIn = (user: Pick<User, 'id' | 'email'>, password: string) =>
      linked.auth.validateAuthenticationDetails(user.id, {
        type: AuthenticationType.LOCAL_PASSWORD,
        details: { password },
      });

    it('sets a password by email and signs in with it, until the module is back', async () => {
      const user = await createLinkedUser();
      expect(await requestLink(user)).toBeUndefined();

      license.missing.add('sso');
      const token = await requestLink(user);
      await linked.passwords.changePasswordViaResetToken(user.id, { token, password: FIRST_RESET_PASSWORD });
      expect(await signsIn(user, FIRST_RESET_PASSWORD)).toBe(true);

      license.missing.clear();
      await expect(signsIn(user, FIRST_RESET_PASSWORD)).rejects.toThrow('LOCAL_LOGIN_FOR_SSO_FORBIDDEN');
      // The link was kept all along.
      const credentials = await source.getRepository(AuthenticationDetail).findBy({ userId: user.id });
      expect(credentials.map((credential) => credential.type).sort()).toEqual([
        AuthenticationType.LOCAL_PASSWORD,
        AuthenticationType.SSO,
      ]);
    });

    it('opens nothing when the license check itself fails', async () => {
      const user = await createLinkedUser();
      license.missing.add('sso');
      const token = await requestLink(user);
      jest.mocked(linked.emailService.sendPasswordResetEmail).mockClear();
      jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      license.failure = new Error('database is away');

      expect(await requestLink(user)).toBeUndefined();
      await expect(
        linked.passwords.changePasswordViaResetToken(user.id, { token, password: FIRST_RESET_PASSWORD }),
      ).rejects.toThrow('database is away');

      license.failure = undefined;
      expect(await signsIn(user, FIRST_RESET_PASSWORD)).toBe(false);
    });

    it('still resets no password for 7 days after a two-factor recovery by an administrator', async () => {
      const user = await createLinkedUser();
      license.missing.add('sso');
      const token = await requestLink(user);
      jest.mocked(linked.emailService.sendPasswordResetEmail).mockClear();
      await linked.recoveryStore.markAdminCodeIssued(user.id, new Date(Date.now() - 6 * DAY));

      expect(await requestLink(user)).toBeUndefined();
      expect(linked.recoveryNotices.passwordResetBlocked).toHaveBeenCalledTimes(1);
      await expect(
        linked.passwords.changePasswordViaResetToken(user.id, { token, password: FIRST_RESET_PASSWORD }),
      ).rejects.toThrow('PasswordResetBlockedAfterTwoFactorRecovery');
      expect(await signsIn(user, FIRST_RESET_PASSWORD)).toBe(false);

      await linked.recoveryStore.markAdminCodeIssued(user.id, new Date(Date.now() - 8 * DAY));
      await linked.passwords.changePasswordViaResetToken(user.id, { token, password: FIRST_RESET_PASSWORD });
      expect(await signsIn(user, FIRST_RESET_PASSWORD)).toBe(true);
    });
  });

  describe('change-password-by-token', () => {
    it('accepts a reset token once and rejects its reuse', async () => {
      const user = await createLocalUser();
      const token = await auth.generatePasswordResetToken(user.email);

      await passwords.changePasswordViaResetToken(user.id, { token, password: FIRST_RESET_PASSWORD });

      expect(await persisted(user.id)).toMatchObject({ passwordResetToken: null, passwordResetTokenExpiresAt: null });
      expect(await passwordMatches(user.id, FIRST_RESET_PASSWORD)).toBe(true);

      await expect(
        passwords.changePasswordViaResetToken(user.id, { token, password: SECOND_RESET_PASSWORD }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(await passwordMatches(user.id, FIRST_RESET_PASSWORD)).toBe(true);
      expect(await passwordMatches(user.id, SECOND_RESET_PASSWORD)).toBe(false);
    });

    it('issues no token when the address changes while the link is being made', async () => {
      const user = await createLocalUser();
      const find = users.findOne.bind(users);
      jest.spyOn(users, 'findOne').mockImplementationOnce(async (options) => {
        const found = await find(options);
        await source.getRepository(User).update(user.id, { email: 'moved@example.test' });
        return found;
      });

      expect(await auth.generatePasswordResetToken(user.email)).toBeNull();
      expect(await persisted(user.id)).toMatchObject({ passwordResetToken: null, passwordResetTokenExpiresAt: null });
    });

    it('changes the password and uses up the reset token also when the password-changed email fails', async () => {
      const user = await createLocalUser();
      const token = await auth.generatePasswordResetToken(user.email);
      jest.spyOn(emailService, 'sendPasswordChangedEmail').mockRejectedValueOnce(new Error('SMTP down'));

      await passwords.changePasswordViaResetToken(user.id, { token, password: FIRST_RESET_PASSWORD });

      expect(await passwordMatches(user.id, FIRST_RESET_PASSWORD)).toBe(true);
      expect(await persisted(user.id)).toMatchObject({ passwordResetToken: null, passwordResetTokenExpiresAt: null });
      await expect(
        passwords.changePasswordViaResetToken(user.id, { token, password: SECOND_RESET_PASSWORD }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(await passwordMatches(user.id, SECOND_RESET_PASSWORD)).toBe(false);
    });

    it('rejects an expired reset token without changing the password or history', async () => {
      const user = await createLocalUser();
      const token = await auth.generatePasswordResetToken(user.email);
      await source.getRepository(User).update(user.id, { passwordResetTokenExpiresAt: new Date(Date.now() - 1000) });

      // A password the policy rejects proves the expiry check runs first.
      await expect(
        passwords.changePasswordViaResetToken(user.id, { token, password: TOO_SHORT_PASSWORD }),
      ).rejects.toThrow(new ForbiddenException('Invalid token'));
      await expect(
        passwords.changePasswordViaResetToken(user.id, { token, password: FIRST_RESET_PASSWORD }),
      ).rejects.toThrow(new ForbiddenException('Invalid token'));
      expect(await passwordMatches(user.id, INITIAL_PASSWORD)).toBe(true);
      expect(await historyCount(user.id)).toBe(0);
    });

    it('rejects a reset token without a stored expiry', async () => {
      const user = await createLocalUser();
      const token = await auth.generatePasswordResetToken(user.email);
      await source.getRepository(User).update(user.id, { passwordResetTokenExpiresAt: null });

      await expect(
        passwords.changePasswordViaResetToken(user.id, { token, password: FIRST_RESET_PASSWORD }),
      ).rejects.toThrow(new ForbiddenException('Invalid token'));
      expect(await passwordMatches(user.id, INITIAL_PASSWORD)).toBe(true);
      expect(await historyCount(user.id)).toBe(0);
    });

    it('keeps the reset token usable when the new password violates the policy', async () => {
      const user = await createLocalUser();
      const token = await auth.generatePasswordResetToken(user.email);

      await expect(
        passwords.changePasswordViaResetToken(user.id, { token, password: TOO_SHORT_PASSWORD }),
      ).rejects.toBeInstanceOf(PasswordPolicyViolationException);
      expect((await persisted(user.id)).passwordResetToken).not.toBeNull();

      await passwords.changePasswordViaResetToken(user.id, { token, password: FIRST_RESET_PASSWORD });
      expect(await passwordMatches(user.id, FIRST_RESET_PASSWORD)).toBe(true);
      expect(await historyCount(user.id)).toBe(1);
    });

    it('accepts a reset token shortly before its expiry', async () => {
      const user = await createLocalUser();
      const token = await auth.generatePasswordResetToken(user.email);
      await source.getRepository(User).update(user.id, { passwordResetTokenExpiresAt: new Date(Date.now() + 60_000) });

      await passwords.changePasswordViaResetToken(user.id, { token, password: FIRST_RESET_PASSWORD });

      expect(await passwordMatches(user.id, FIRST_RESET_PASSWORD)).toBe(true);
    });
  });

  describe('links and the value kept for them', () => {
    it('resets the password with the link token only', async () => {
      const user = await createLocalUser();
      const token = await auth.generatePasswordResetToken(user.email);
      const before = await persisted(user.id);

      await expect(
        passwords.changePasswordViaResetToken(user.id, {
          token: before.passwordResetToken as string,
          password: FIRST_RESET_PASSWORD,
        }),
      ).rejects.toThrow(new ForbiddenException('Invalid token'));
      expect((await persisted(user.id)).passwordResetToken).toBe(before.passwordResetToken);
      expect(await passwordMatches(user.id, INITIAL_PASSWORD)).toBe(true);

      await passwords.changePasswordViaResetToken(user.id, { token, password: FIRST_RESET_PASSWORD });
      expect(await passwordMatches(user.id, FIRST_RESET_PASSWORD)).toBe(true);
    });

    it('confirms an address and accepts an invitation with the link token only', async () => {
      const { user, token } = await invite();
      const stored = (await persisted(user.id)).emailVerificationToken as string;

      await expect(auth.verifyEmail(user.email, stored)).rejects.toBeInstanceOf(
        UserEmailInvalidVerificationTokenException,
      );
      await expect(
        stack.registration.acceptInvitation({ email: user.email, token: stored, password: FIRST_RESET_PASSWORD }),
      ).rejects.toBeInstanceOf(UserEmailInvalidVerificationTokenException);
      expect(await persisted(user.id)).toMatchObject({ isEmailVerified: false, emailVerificationToken: stored });

      await auth.verifyEmail(user.email, token);
      expect((await persisted(user.id)).isEmailVerified).toBe(true);
    });

    it('deletes the account with the link token only, and accepts the link again afterwards', async () => {
      const user = await createLocalUser();
      const mail = jest.spyOn(emailService, 'sendDeleteAccountConfirmationEmail').mockResolvedValue(undefined);
      await users.requestSelfDeletion(user.id);
      const token = mail.mock.lastCall?.[1] as string;
      const stored = (await persisted(user.id)).deleteAccountToken as string;

      await expect(users.confirmSelfDeletion(user.email, stored)).rejects.toThrow('DeleteAccountTokenInvalidException');
      expect((await persisted(user.id)).deletedAt).toBeNull();

      await users.confirmSelfDeletion(user.email, token);
      await expect(users.confirmSelfDeletion(user.email, token)).resolves.toBeNull();
      await expect(users.confirmSelfDeletion(user.email, stored)).rejects.toThrow('DeleteAccountTokenInvalidException');
      expect(await source.getRepository(User).findOneBy({ id: user.id })).toBeNull();
    });

    it('keeps only a hash for an email change, and the mailed link confirms the address', async () => {
      const user = await createLocalUser();
      const mail = jest.spyOn(emailService, 'sendVerificationEmail').mockResolvedValue(undefined);
      const email = `changed-${user.id}@example.test`;

      await users.changeEmail(user.id, email, user);

      const token = mail.mock.lastCall?.[1] as string;
      const stored = (await persisted(user.id)).emailVerificationToken;
      expect(stored).toHaveLength(43);
      expect(stored).not.toBe(token);
      await auth.verifyEmail(email, token);
      expect(await persisted(user.id)).toMatchObject({ email, isEmailVerified: true, emailVerificationToken: null });
    });

    it('restores the previous address when the mail about an email change fails', async () => {
      const user = await createLocalUser();
      jest.spyOn(emailService, 'sendVerificationEmail').mockRejectedValueOnce(new Error('SMTP down'));

      await expect(users.changeEmail(user.id, `failed-${user.id}@example.test`, user)).rejects.toThrow('SMTP down');

      expect(await persisted(user.id)).toMatchObject({ email: user.email, emailVerificationToken: null });
    });

    it('accepts an email change link sent before an update', async () => {
      const user = await createLocalUser();
      const token = 'AbCdEfGhIjKlMnOpQr_-1';
      await users.updateOne(user.id, {
        emailVerificationToken: token,
        emailVerificationTokenExpiresAt: new Date(Date.now() + 60_000),
      });

      await auth.verifyEmail(user.email, token);

      expect(await persisted(user.id)).toMatchObject({ isEmailVerified: true, emailVerificationToken: null });
    });
  });

  describe('verifyEmail', () => {
    it('accepts a verification token once and rejects its reuse', async () => {
      const user = await createLocalUser();
      const token = await auth.generateEmailVerificationToken(user);

      await auth.verifyEmail(user.email, token);

      expect(await persisted(user.id)).toMatchObject({
        isEmailVerified: true,
        emailVerificationToken: null,
        emailVerificationTokenExpiresAt: null,
      });
      await expect(auth.verifyEmail(user.email, token)).rejects.toBeInstanceOf(
        UserEmailInvalidVerificationTokenException,
      );
    });
  });

  describe('acceptInvitation', () => {
    const localPasswords = (userId: number) =>
      source.getRepository(AuthenticationDetail).count({ where: { userId, type: AuthenticationType.LOCAL_PASSWORD } });

    it('writes nothing for a refused password and accepts a good one on the same link', async () => {
      const { user, token } = await invite();
      const before = await persisted(user.id);
      const forget = jest.spyOn(stack.mailLimits, 'forget');
      const consume = jest.spyOn(users, 'consumeEmailVerificationToken');

      for (let attempt = 0; attempt < 3; attempt++) {
        await expect(
          stack.registration.acceptInvitation({ email: user.email, token, password: TOO_SHORT_PASSWORD }),
        ).rejects.toBeInstanceOf(PasswordPolicyViolationException);
      }

      expect(await persisted(user.id)).toMatchObject({
        isEmailVerified: false,
        emailVerificationToken: before.emailVerificationToken,
        emailVerificationTokenExpiresAt: before.emailVerificationTokenExpiresAt,
      });
      expect(await localPasswords(user.id)).toBe(0);
      expect(forget).not.toHaveBeenCalled();
      // Consuming the token is what records setup completion.
      expect(consume).not.toHaveBeenCalled();

      const accepted = await stack.registration.acceptInvitation({
        email: user.email,
        token,
        password: FIRST_RESET_PASSWORD,
      });

      expect(consume).toHaveBeenCalledTimes(1);
      expect(accepted).toMatchObject({ id: user.id, isEmailVerified: true });
      expect(await persisted(user.id)).toMatchObject({ isEmailVerified: true, emailVerificationToken: null });
      expect(await localPasswords(user.id)).toBe(1);
      expect(await passwordMatches(user.id, FIRST_RESET_PASSWORD)).toBe(true);
      expect(forget).toHaveBeenCalledWith('verification', user.email);
      await expect(
        stack.registration.acceptInvitation({ email: user.email, token, password: SECOND_RESET_PASSWORD }),
      ).rejects.toBeInstanceOf(UserEmailInvalidVerificationTokenException);
    });

    it.each([TOO_SHORT_PASSWORD, FIRST_RESET_PASSWORD])(
      'refuses an unusable link without evaluating the password "%s"',
      async (password) => {
        const { user, token } = await invite();
        const used = await invite();
        await auth.verifyEmail(used.user.email, used.token);
        const expired = await invite();
        await source
          .getRepository(User)
          .update(expired.user.id, { emailVerificationTokenExpiresAt: new Date(Date.now() - 1000) });
        const validate = jest.spyOn(stack.passwordPolicy, 'validate');

        for (const [email, attempted] of [
          ['nobody@example.test', token],
          [user.email, 'wrong-token'],
          [used.user.email, used.token],
        ]) {
          await expect(
            stack.registration.acceptInvitation({ email, token: attempted, password }),
          ).rejects.toStrictEqual(new UserEmailInvalidVerificationTokenException());
        }
        await expect(
          stack.registration.acceptInvitation({ email: expired.user.email, token: expired.token, password }),
        ).rejects.toStrictEqual(new UserEmailVerificationTokenExpiredException());
        expect(validate).not.toHaveBeenCalled();
      },
    );

    it('refuses the link, and leaves the new one usable, when it is replaced while the password is checked', async () => {
      const { user, token } = await invite();
      let replacement = '';
      jest.spyOn(stack.passwordPolicy, 'validate').mockImplementationOnce(async () => {
        replacement = await auth.generateEmailVerificationToken(user);
        return { ok: true, errors: [] };
      });

      await expect(
        stack.registration.acceptInvitation({ email: user.email, token, password: FIRST_RESET_PASSWORD }),
      ).rejects.toBeInstanceOf(UserEmailInvalidVerificationTokenException);

      expect(await localPasswords(user.id)).toBe(0);
      expect(await persisted(user.id)).toMatchObject({ isEmailVerified: false });
      await expect(
        stack.registration.acceptInvitation({
          email: user.email,
          token: replacement,
          password: FIRST_RESET_PASSWORD,
        }),
      ).resolves.toMatchObject({ id: user.id });
    });

    it('refuses the link of an account that got a password through a reset link', async () => {
      const { user, token } = await invite();
      const resetToken = await auth.generatePasswordResetToken(user.email);
      await passwords.changePasswordViaResetToken(user.id, { token: resetToken, password: FIRST_RESET_PASSWORD });
      // Using the mailed reset link proved the address, so it ended the invitation link.
      expect(await persisted(user.id)).toMatchObject({ isEmailVerified: true, emailVerificationToken: null });

      await expect(
        stack.registration.acceptInvitation({ email: user.email, token, password: SECOND_RESET_PASSWORD }),
      ).rejects.toStrictEqual(new UserEmailInvalidVerificationTokenException());
      expect(await passwordMatches(user.id, FIRST_RESET_PASSWORD)).toBe(true);
    });

    it.each([TOO_SHORT_PASSWORD, SECOND_RESET_PASSWORD])(
      'refuses the link of an account that got a password from an administrator, for the password "%s"',
      async (password) => {
        const { user, token } = await invite();
        await passwords.setUserPassword(user.id, { password: FIRST_RESET_PASSWORD });
        const before = await persisted(user.id);
        expect(before.emailVerificationToken).toEqual(expect.any(String));

        await expect(stack.registration.acceptInvitation({ email: user.email, token, password })).rejects.toStrictEqual(
          new UserEmailInvalidVerificationTokenException(),
        );

        expect(await persisted(user.id)).toMatchObject({
          isEmailVerified: false,
          emailVerificationToken: before.emailVerificationToken,
        });
        expect(await passwordMatches(user.id, FIRST_RESET_PASSWORD)).toBe(true);
      },
    );

    it('logs neither the password nor the full token', async () => {
      const logged: string[] = [];
      for (const level of ['verbose', 'debug', 'log', 'warn', 'error'] as const) {
        jest.spyOn(Logger.prototype, level).mockImplementation((...parts: unknown[]) => {
          logged.push(inspect(parts, { depth: null }));
        });
      }
      const { user, token } = await invite();

      for (const password of [TOO_SHORT_PASSWORD, FIRST_RESET_PASSWORD]) {
        await stack.registration.acceptInvitation({ email: user.email, token, password }).catch(() => undefined);
      }

      expect(await localPasswords(user.id)).toBe(1);
      const output = logged.join('\n');
      expect(output).toContain('Accepting invitation');
      for (const secret of [TOO_SHORT_PASSWORD, FIRST_RESET_PASSWORD, token]) expect(output).not.toContain(secret);
    });
  });

  describe('racing requests on independent connections', () => {
    let secondSource: DataSource;
    let second: ReturnType<typeof buildStack>;

    beforeAll(async () => {
      secondSource = await createTestDataSource({ location: database.location });
      second = buildStack(secondSource);
    });

    afterAll(async () => {
      await closeTestDataSource(secondSource);
    });

    it('lets exactly one of two concurrent resets with the same token change the password', async () => {
      for (let round = 0; round < 5; round++) {
        const user = await createLocalUser();
        const token = await auth.generatePasswordResetToken(user.email);

        const settled = await Promise.allSettled([
          passwords.changePasswordViaResetToken(user.id, { token, password: FIRST_RESET_PASSWORD }),
          second.passwords.changePasswordViaResetToken(user.id, { token, password: SECOND_RESET_PASSWORD }),
        ]);

        expect(settled.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
        const rejected = settled.find((result) => result.status === 'rejected') as PromiseRejectedResult;
        expect(rejected.reason).toBeInstanceOf(ForbiddenException);
        const winner = settled[0].status === 'fulfilled' ? FIRST_RESET_PASSWORD : SECOND_RESET_PASSWORD;
        const loser = winner === FIRST_RESET_PASSWORD ? SECOND_RESET_PASSWORD : FIRST_RESET_PASSWORD;
        expect(await passwordMatches(user.id, winner)).toBe(true);
        expect(await passwordMatches(user.id, loser)).toBe(false);
        expect(await persisted(user.id)).toMatchObject({ passwordResetToken: null });
      }
    }, 60_000);

    it('lets exactly one of two concurrent invitation accepts store its password', async () => {
      for (let round = 0; round < 5; round++) {
        const { user, token } = await invite();

        const settled = await Promise.allSettled([
          stack.registration.acceptInvitation({ email: user.email, token, password: FIRST_RESET_PASSWORD }),
          second.registration.acceptInvitation({ email: user.email, token, password: SECOND_RESET_PASSWORD }),
        ]);

        expect(settled.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
        const rejected = settled.find((result) => result.status === 'rejected') as PromiseRejectedResult;
        expect(rejected.reason).toBeInstanceOf(UserEmailInvalidVerificationTokenException);
        const winner = settled[0].status === 'fulfilled' ? FIRST_RESET_PASSWORD : SECOND_RESET_PASSWORD;
        expect(await passwordMatches(user.id, winner)).toBe(true);
        expect(await source.getRepository(AuthenticationDetail).count({ where: { userId: user.id } })).toBe(1);
      }
    }, 60_000);

    it('lets exactly one of two concurrent verifications with the same token succeed', async () => {
      for (let round = 0; round < 5; round++) {
        const user = await createLocalUser();
        const token = await auth.generateEmailVerificationToken(user);

        const settled = await Promise.allSettled([
          auth.verifyEmail(user.email, token),
          second.auth.verifyEmail(user.email, token),
        ]);

        expect(settled.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
        const rejected = settled.find((result) => result.status === 'rejected') as PromiseRejectedResult;
        expect(rejected.reason).toBeInstanceOf(UserEmailInvalidVerificationTokenException);
        expect(await persisted(user.id)).toMatchObject({ isEmailVerified: true, emailVerificationToken: null });
      }
    }, 60_000);
  });
});
