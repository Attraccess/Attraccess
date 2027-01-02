import { getSupportedDeviceLanguage } from '@attraccess/shared';
import type {
  ListSort,
  NewUser,
  SSOProviderType,
  UserAccount,
  UserPatch,
  UserRecord,
  UserSortField,
} from '@attraccess/application-models';

import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';

import { randomBytes } from 'crypto';

import { LicenseError, LicenseModuleType, LicenseService } from '../../../license/license.service';
import { isModuleAvailable } from '../../../license/module-available';
import { LicenseRefusedException } from '../../../license/license-refused.exception';

import { MetricsService } from '../../../metrics/metrics.service';

import { RbacService } from '../../rbac/rbac.service';
import { z } from 'zod';
import { PaginationOptions } from '../../../types/request';
import type { TransactionContext } from '../../../database/transaction-context';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../database/unit-of-work';
import { normalizeEmail } from './normalize-email';
import { normalizeUserName } from './normalize-name';
import {
  USER_STORE,
  UserIdentityTakenError,
  type FirstTimeSetupAccountSnapshot,
  type RegisteredAccount,
  type UserIdentityField,
  type UserStore,
} from '../user-store.port';

export type UserListOptions = PaginationOptions &
  ListSort<UserSortField> & {
    search?: string;
    /** Whether `search` also matches e-mail addresses; only for callers who may read them (`users.read`). */
    searchEmail?: boolean;
    ids?: number[];
    roleId?: number;
    roleIds?: number[];
    excludeRoleIds?: number[];
    roleMatch?: 'any' | 'all';
    emailVerified?: boolean;
    ssoProviderIds?: number[];
    excludeSsoProviderIds?: number[];
    ssoProviderNone?: boolean;
    hasSsoProvider?: boolean;
    ssoProviderMatch?: 'any' | 'all';
    includeRoles?: boolean;
  };

export class DeleteAccountTokenInvalidException extends BadRequestException {
  constructor() {
    super('DeleteAccountTokenInvalidException');
  }
}

export class DeleteAccountTokenExpiredException extends UnauthorizedException {
  constructor() {
    super('DeleteAccountTokenExpiredException');
  }
}

/** The 400 for an email or username another account holds. */
export const identityTakenException = (field: UserIdentityField) =>
  new BadRequestException(field === 'email' ? 'Email already exists' : 'Username already exists');

export class UserHasActiveUsageSessionsException extends BadRequestException {
  constructor() {
    super('UserHasActiveUsageSessions');
  }
}

export type UpdateUserData = Pick<
  UserPatch,
  | 'firstName'
  | 'lastName'
  | 'externalIdentifier'
  | 'emailVerificationToken'
  | 'emailVerificationTokenExpiresAt'
  | 'isEmailVerified'
  | 'passwordResetToken'
  | 'passwordResetTokenExpiresAt'
  | 'lockedUntil'
  | 'failedLoginAttempts'
  | 'firstFailedLoginAt'
>;

export const FindOneOptionsSchema = z
  .object({
    id: z.number(),
    username: z.string().min(1),
    email: z.string().email(),
  })
  .partial()
  .refine((data) => Object.values(data).filter((val) => val !== undefined).length > 0, {
    message: 'At least one search criteria must be provided',
  });

export type FindOneOptions = z.infer<typeof FindOneOptionsSchema>;

/** Looking up, creating and naming user accounts. */
@Injectable()
export class UserAccounts {
  private readonly logger = new Logger('UsersService');

  constructor(
    @Inject(USER_STORE) private readonly store: UserStore,
    private readonly licenseService: LicenseService,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    private readonly metricsService: MetricsService,
    private readonly rbacService: RbacService,
  ) {}

  async findOne(
    options: FindOneOptions,
    relations?: readonly string[],
    context?: TransactionContext,
  ): Promise<UserAccount | null> {
    const validatedOptions = FindOneOptionsSchema.parse(
      options.email === undefined ? options : { ...options, email: normalizeEmail(options.email) },
    );

    return this.store.findUser(
      {
        id: validatedOptions.id,
        username: validatedOptions.username === undefined ? undefined : this.cleanupUsername(validatedOptions.username),
        email: validatedOptions.email,
      },
      relations?.includes('authenticationDetails') ?? false,
      context,
    );
  }

  /**
   * Whether the account signs in through SSO now: it is linked and the SSO module is in effect. Without the module it
   * is an ordinary account (password sign-in, reset and changes); the stored link is kept and applies again when the
   * module returns. A license check that fails for another reason throws, so it never opens password access.
   */
  public async isSSOUser(userId: number): Promise<boolean> {
    if (!(await this.store.hasSsoCredential(userId))) return false;
    return isModuleAvailable(this.licenseService, LicenseModuleType.SSO);
  }

  public async findOneBySSO(
    providerType: SSOProviderType,
    providerId: number,
    subject: string,
  ): Promise<UserAccount | null> {
    return this.store.findUserBySso(providerType, providerId, subject);
  }

  async countUsers(): Promise<number> {
    return this.store.countUsers();
  }

  async findByEmailsOrUsernames(emails: string[], usernames: string[]): Promise<UserRecord[]> {
    const normalizedEmails = Array.from(new Set(emails.map(normalizeEmail).filter((email) => email !== '')));
    const normalizedUsernames = Array.from(
      new Set(usernames.map((username) => this.cleanupUsername(username)).filter((username) => username !== '')),
    );
    return this.store.findByEmailsOrUsernames(normalizedEmails, normalizedUsernames);
  }

  async createOne(
    userData: {
      username: string;
      firstName?: string | null;
      lastName?: string | null;
      email: string;
      externalIdentifier: string | null;
      isEmailVerified?: boolean;
      skipUsernameSanitization?: boolean;
      locale?: string;
      isFirstTimeSetupAdmin?: boolean;
    },
    context?: TransactionContext,
    options: { excludedUserIdFromLicenseUsage?: number } = {},
  ): Promise<UserRecord> {
    const data = {
      username: this.cleanupUsername(userData.username),
      firstName: normalizeUserName(userData.firstName),
      lastName: normalizeUserName(userData.lastName),
      email: normalizeEmail(userData.email),
      externalIdentifier: userData.externalIdentifier?.trim() ?? null,
      isEmailVerified: userData.isEmailVerified ?? false,
    };
    this.logger.debug(`Creating new user - username: ${data.username}, email: ${data.email}`);

    if (!userData.skipUsernameSanitization) {
      this.validateUsernameOrThrow(data.username);
    }

    // The checks and the insert run under the account creation lock, held until the transaction ends: a concurrent
    // registration (on any API instance) waits and then sees this one, so only one of them can be the first user.
    const create = async (transaction: TransactionContext) => {
      await this.store.lockAccountCreation(transaction);
      await this.assertWithinLicense(options.excludedUserIdFromLicenseUsage, transaction);
      await this.assertIdentityAvailable(data, transaction);

      this.logger.debug('Checking if this is the first user in the system');
      const isFirstUser = await this.isFirstAccount(transaction);

      this.logger.debug('Saving new user to database');
      // Save and role assignment share the transaction, so a role-assignment failure doesn't leave an
      // administrator-less account on a fresh install.
      const saved = await this.insertOrThrowTaken(
        {
          ...data,
          // Keep an unknown preference distinct from the system fallback.
          locale: getSupportedDeviceLanguage(userData.locale) ? userData.locale.trim() : 'und',
        },
        transaction,
      );
      if (isFirstUser || userData.isFirstTimeSetupAdmin) {
        this.logger.debug('First user in system - assigning administrator role');
        await this.rbacService.assignRoleByKey(saved.id, 'administrator', transaction);
      } else {
        await this.rbacService.assignDefaultRoles(saved.id, transaction);
      }
      return saved;
    };
    const savedUser = context ? await create(context) : await this.uow.run(create);
    this.logger.debug(`User saved with ID: ${savedUser.id}`);

    if (!context) {
      this.recordCreatedUser(savedUser);
    }
    return savedUser;
  }

  /** Whether the next account is the first of a new installation. The caller holds the account creation lock. */
  public async isFirstAccount(context: TransactionContext): Promise<boolean> {
    return (await this.store.countUsers({}, context)) === 0 && !(await this.store.isSetupCompleted(context));
  }

  /**
   * The first administrator needs no license: without an account nobody could add one. "First" is decided here, under
   * the account creation lock; correcting the details of the unverified first administrator leaves that account out of
   * the count (`excludingUserId`, which `releaseFirstTimeSetupAdminIdentifiers` claimed as the only account). An
   * installation that is recorded as set up gets no exemption, also not without accounts.
   */
  private async assertWithinLicense(excludingUserId: number | undefined, context: TransactionContext): Promise<void> {
    const currentAmountOfUsers = await this.store.countUsers({ excludingUserId }, context);
    if (currentAmountOfUsers === 0 && !(await this.store.isSetupCompleted(context))) return;
    try {
      await this.licenseService.verifyLicense({ usageLimits: { users: currentAmountOfUsers } });
    } catch (error) {
      if (error instanceof LicenseError) {
        this.logger.warn(`Blocking user creation due to license: ${error.reason}`);
        throw new LicenseRefusedException(error);
      }
      throw error;
    }
  }

  private async assertIdentityAvailable(
    data: { email: string; username: string },
    context: TransactionContext,
  ): Promise<void> {
    this.logger.debug(`Checking if email already exists: ${data.email}`);
    if (await this.findOne({ email: data.email }, undefined, context)) {
      this.logger.debug(`Email already exists: ${data.email}`);
      throw identityTakenException('email');
    }
    this.logger.debug(`Checking if username already exists: ${data.username}`);
    if (await this.findOne({ username: data.username }, undefined, context)) {
      this.logger.debug(`Username already exists: ${data.username}`);
      throw identityTakenException('username');
    }
  }

  /** Inserts the user; an identity a concurrent write took after the checks is the same 400 as the checks give. */
  private async insertOrThrowTaken(user: NewUser, context: TransactionContext): Promise<UserRecord> {
    try {
      return await this.store.insertUser(user, context);
    } catch (error) {
      if (error instanceof UserIdentityTakenError) throw identityTakenException(error.field);
      throw error;
    }
  }

  public recordCreatedUser(user: Pick<UserRecord, 'locale'>): void {
    this.metricsService.usersRegisteredTotal.inc();
    this.metricsService.usersTotal.inc();
    this.metricsService.usersPerLocale.inc({ locale: user.locale ?? 'en' });
  }

  /** False when the account stays, because it is in use by now. */
  public async rollbackFailedRegistration(user: RegisteredAccount): Promise<boolean> {
    // This is only used for a just-created account whose verification email could not be sent.
    // It bypasses normal account-deletion rules so the first administrator can be retried.
    return this.store.discardUser(user);
  }

  public async releaseFirstTimeSetupAdminIdentifiers(context?: TransactionContext): Promise<UserRecord> {
    if (!context) return this.uow.run((transaction) => this.releaseFirstTimeSetupAdminIdentifiers(transaction));
    // Under the account creation lock a concurrent claim or registration has committed (and is seen) or waits.
    await this.store.lockAccountCreation(context);
    const completed = await this.store.isSetupCompleted(context);
    const existingAdmin = completed ? null : await this.store.findFirstUser(context);
    if (!existingAdmin || existingAdmin.isEmailVerified) {
      throw new ForbiddenException('First-time setup is already complete');
    }

    const suffix = randomBytes(6).toString('base64url').slice(0, 8);
    // Claim the setup account only while it is the sole active account.
    const claimed = await this.store.claimFirstTimeSetupAccount(
      existingAdmin.id,
      {
        username: `first-time-setup-${existingAdmin.id}-${suffix}`,
        email: normalizeEmail(`first-time-setup-${existingAdmin.id}-${suffix}@deleted.local`),
      },
      context,
    );
    // Confirmations do not take the account creation lock. The claim holds the row of the account from here on, so
    // the record read now is final for it.
    if (!claimed || (await this.store.isSetupCompleted(context))) {
      throw new ForbiddenException('First-time setup is already complete');
    }

    return existingAdmin;
  }

  /** False when the replacement stays, because it is in use by now. */
  public async rollbackFirstTimeSetupAdminReplacement(
    replacement: RegisteredAccount,
    existingAdmin: FirstTimeSetupAccountSnapshot,
  ): Promise<boolean> {
    return this.store.restoreFirstTimeSetupAccount(replacement, existingAdmin);
  }

  public validateUsernameOrThrow(username: string): void {
    const trimmed = (username ?? '').trim();
    // Centralized username validation rules
    const minLength = 3;
    const maxLength = 32;
    const allowed = /^[a-zA-Z0-9_\-.]+$/;

    if (trimmed.length < minLength || trimmed.length > maxLength) {
      throw new BadRequestException('Invalid username length');
    }
    if (!allowed.test(trimmed)) {
      throw new BadRequestException('Invalid username format');
    }
  }

  public cleanupUsername(username: string): string {
    return username.trim().toLowerCase();
  }

  private normalizeUsernameCandidate(value: string): string {
    const cleaned = this.cleanupUsername(value)
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9_.-]+/g, '.')
      .replace(/\.+/g, '.')
      .replace(/^[._-]+|[._-]+$/g, '');
    return cleaned;
  }

  public buildUsernameFromSSOClaim(rawUsername?: string | null, fallback?: string): string {
    const candidates = [rawUsername, fallback].filter(
      (candidate): candidate is string => typeof candidate === 'string' && candidate.trim().length > 0,
    );

    for (const candidate of candidates) {
      const normalized = this.normalizeUsernameCandidate(candidate);
      if (!normalized) {
        continue;
      }

      const truncated = normalized.slice(0, 32).replace(/[._-]+$/g, '');
      if (!truncated) {
        continue;
      }

      try {
        this.validateUsernameOrThrow(truncated);
        return truncated;
      } catch {
        continue;
      }
    }

    const suffix = randomBytes(6).toString('base64url').slice(0, 8).toLowerCase();
    return `sso-user-${suffix}`;
  }
}
