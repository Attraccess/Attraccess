import { MailRequestLimitService } from '../rate-limiting/mail-request-limit.service';
import { createMock } from '@golevelup/ts-jest';
import { ForbiddenException } from '@nestjs/common';
import {
  AuthenticationDetail,
  PasswordHistory,
  PasswordPolicy,
  PasswordPolicyOverride,
  TwoFactorAdminCode,
  TwoFactorIdentityCheck,
  TwoFactorRecoveryCode,
  TwoFactorRecoveryRequest,
  TwoFactorUserState,
  User,
} from '@attraccess/database-entities';
import { AuthenticationType } from '@attraccess/application-models';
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
import { LicenseService } from '../../license/license.service';
import { MetricsService } from '../../metrics/metrics.service';
import { SessionService } from '../auth/session.service';
import { AuthService, UserEmailInvalidVerificationTokenException } from '../auth/auth.service';
import { HibpClient } from '../password-policy/hibp.client';
import { PasswordPolicyViolationException } from '../password-policy/password-policy.errors';
import { PasswordPolicyService } from '../password-policy/password-policy.service';
import { ZxcvbnService } from '../password-policy/zxcvbn.service';
import { RbacService } from '../rbac/rbac.service';
import { composeUsersService } from './fixtures/compose.test-fixture';
import { UserPasswordService } from './user-password.service';
import { UsersService } from './users.service';

const INITIAL_PASSWORD = 'Initial-Hummingbird-9!plate';
const FIRST_RESET_PASSWORD = 'Tr0ub4dor-Hummingbird-9!plate';
const SECOND_RESET_PASSWORD = 'Diff3rent-Hummingbird-9!plate';
const TOO_SHORT_PASSWORD = 'a1!';

/** One application stack (services and stores) on its own connection to the database. */
function buildStack(db: DataSource) {
  const rbac = createMock<RbacService>({ getEffectivePermissions: async () => new Set<string>() });
  const emailService = createMock<EmailService>();
  const tokenHash = new TokenHashService({
    get: () => ({ MAIN_SECRET: 'single-use-token-secret' }),
  } as never);
  const users = composeUsersService(
    db.getRepository(User),
    undefined,
    undefined,
    undefined,
    createMock<LicenseService>(),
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
  const passwords = new UserPasswordService(
    users,
    auth,
    emailService,
    tokenHash,
    passwordPolicy,
    recoveryStore,
    createMock<RecoveryNoticesService>(),
    new MailRequestLimitService(),
    createMock<BruteForceProtectionService>({ runAccountAttempt: async (_userId, attempt) => attempt() }),
  );
  return { users, auth, passwords, emailService };
}

describe('single-use reset and verification tokens (integration)', () => {
  let source: DataSource;
  let database: TestDatabaseLocation;
  let users: UsersService;
  let auth: AuthService;
  let passwords: UserPasswordService;
  let emailService: EmailService;
  let userCount = 0;

  beforeAll(async () => {
    database = await createTestDatabaseLocation();
    source = await createTestDataSource({ location: database.location });

    ({ users, auth, passwords, emailService } = buildStack(source));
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

  const persisted = (id: number) => source.getRepository(User).findOneByOrFail({ id });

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

    it('consumes the reset token even when the password-changed email fails', async () => {
      const user = await createLocalUser();
      const token = await auth.generatePasswordResetToken(user.email);
      jest.spyOn(emailService, 'sendPasswordChangedEmail').mockRejectedValueOnce(new Error('SMTP down'));

      await expect(
        passwords.changePasswordViaResetToken(user.id, { token, password: FIRST_RESET_PASSWORD }),
      ).rejects.toThrow('SMTP down');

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
