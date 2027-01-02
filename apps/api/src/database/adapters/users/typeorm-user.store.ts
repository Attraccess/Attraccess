import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  AuthenticationType,
  type AnonymizeUserOutcome,
  type NewUser,
  type SSOProviderType,
  type UserAccount,
  type UserListQuery,
  type UserPatch,
  type UserRecord,
} from '@attraccess/application-models';
import { ResourceUsage, User } from '@attraccess/database-entities';
import { DataSource, EntityManager, FindOptionsWhere, In, IsNull, Not } from 'typeorm';
import {
  UserIdentityTakenError,
  type DeleteAccountRequest,
  type EmailChangeSnapshot,
  type UserIdentity,
  type UserIdentityField,
  type UserLookup,
  type FirstTimeSetupAccountSnapshot,
  type RegisteredAccount,
  type UserStore,
} from '../../../users-and-auth/users/user-store.port';
import { uniqueViolationConstraint } from '../../persistence-errors';
import type { TransactionContext } from '../../transaction-context';
import { TransactionContextResolver } from '../transaction-context';
import { toUserAccount, toUserRecord } from './user-mapping';
import { applyListSort } from '../list-sort';
import { isSetupCompleted, recordSetupCompleted } from '../settings/setup-state';
import { applyUserListFilters, USER_DISPLAY_NAME_SORT_SQL, USER_SORT_COLUMNS } from './user-list-query';
import { findRelations } from '../find-options';
import { removePersonalRecords } from './personal-records';

/**
 * Advisory lock key (one key, transaction-scoped) that serialises account creation and the first-time-setup claim
 * across connections and API instances. Listed with the other keys in `../resources/resource-locks.ts`.
 */
const ACCOUNT_CREATION_LOCK = 584_102;

/** The identity column whose unique constraint rejected a user insert or update, when that was the reason. */
function takenIdentity(manager: EntityManager, error: unknown): UserIdentityField | undefined {
  const constraint = uniqueViolationConstraint(error);
  if (!constraint) return undefined;
  const unique = manager.connection
    .getMetadata(User)
    .uniques.find((candidate) => candidate.name === constraint && candidate.columns.length === 1);
  const column = unique?.columns[0].propertyName;
  return column === 'email' || column === 'username' ? column : undefined;
}

@Injectable()
export class TypeOrmUserStore implements UserStore {
  constructor(
    @InjectDataSource() private readonly source: DataSource,
    private readonly tx: TransactionContextResolver,
  ) {}

  private manager(context?: TransactionContext): EntityManager {
    return this.tx.manager(context);
  }

  async findUser(
    lookup: UserLookup,
    withCredentials = false,
    context?: TransactionContext,
  ): Promise<UserAccount | null> {
    const user = await this.manager(context)
      .getRepository(User)
      .findOne({ where: lookup, relations: findRelations(withCredentials ? ['authenticationDetails'] : undefined) });
    return user ? toUserAccount(user) : null;
  }

  async findUserBySso(providerType: SSOProviderType, providerId: number, subject: string): Promise<UserAccount | null> {
    const user = await this.source
      .getRepository(User)
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.authenticationDetails', 'authenticationDetails')
      .where('authenticationDetails.type = :type', { type: AuthenticationType.SSO })
      .andWhere('authenticationDetails.providerType = :providerType', { providerType })
      .andWhere('authenticationDetails.providerId = :providerId', { providerId })
      .andWhere('authenticationDetails.ssoSubject = :subject', { subject })
      .getOne();
    return user ? toUserAccount(user) : null;
  }

  async hasSsoCredential(userId: number): Promise<boolean> {
    const ssoUser = await this.source
      .getRepository(User)
      .createQueryBuilder('user')
      .where('user.id = :id', { id: userId })
      .leftJoin('user.authenticationDetails', 'authenticationDetails')
      .andWhere('authenticationDetails.type = :type', { type: AuthenticationType.SSO })
      .getOne();
    return !!ssoUser;
  }

  async countUsers(options: { excludingUserId?: number } = {}, context?: TransactionContext): Promise<number> {
    const repository = this.manager(context).getRepository(User);
    return options.excludingUserId === undefined
      ? repository.count()
      : repository.count({ where: { id: Not(options.excludingUserId) } });
  }

  async findByEmailsOrUsernames(emails: string[], usernames: string[]): Promise<UserRecord[]> {
    const where: FindOptionsWhere<User>[] = [];
    if (emails.length) where.push({ email: In(emails) });
    if (usernames.length) where.push({ username: In(usernames) });
    if (!where.length) return [];
    return (await this.source.getRepository(User).find({ where })).map(toUserRecord);
  }

  async findFirstUser(context?: TransactionContext): Promise<UserRecord | null> {
    const [first] = await this.manager(context).getRepository(User).find({ take: 1 });
    return first ? toUserRecord(first) : null;
  }

  async findUserIdsWithActiveUsage(userIds: number[], context?: TransactionContext): Promise<number[]> {
    if (!userIds.length) return [];
    const rows = await this.manager(context)
      .getRepository(ResourceUsage)
      .createQueryBuilder('usage')
      .select('DISTINCT usage.userId', 'userId')
      .where('usage.userId = ANY(:userIds)', { userIds })
      .andWhere('usage.endTime IS NULL')
      .getRawMany<{ userId: number }>();
    return rows.map((row) => Number(row.userId));
  }

  async listUsers(query: UserListQuery): Promise<{ users: UserAccount[]; total: number }> {
    const skip = (query.page - 1) * query.limit;
    const repository = this.source.getRepository(User);

    const builder = repository.createQueryBuilder('user');
    applyUserListFilters(builder, query);
    if (!applyListSort(builder, query, USER_SORT_COLUMNS, 'user.id')) {
      builder
        .addSelect(USER_DISPLAY_NAME_SORT_SQL, 'user_display_name_sort')
        .orderBy('user_display_name_sort', 'ASC')
        .addOrderBy('user.id', 'ASC');
    }
    const [users, total] = await builder.skip(skip).take(query.limit).getManyAndCount();
    return { users: users.map(toUserAccount), total };
  }

  async lockAccountCreation(context: TransactionContext): Promise<void> {
    await this.manager(context).query('SELECT pg_advisory_xact_lock($1)', [ACCOUNT_CREATION_LOCK]);
  }

  async isSetupCompleted(context: TransactionContext): Promise<boolean> {
    return isSetupCompleted(this.manager(context));
  }

  async recordSetupCompleted(context?: TransactionContext): Promise<void> {
    await recordSetupCompleted(this.manager(context));
  }

  async insertUser(user: NewUser, context?: TransactionContext): Promise<UserRecord> {
    const [saved] = await this.insertUsers([user], context);
    return saved;
  }

  async insertUsers(users: NewUser[], context?: TransactionContext): Promise<UserRecord[]> {
    if (!users.length) return [];
    return this.tx.run(context, async (manager) => {
      const repository = manager.getRepository(User);
      const entities = users.map((data) => {
        const entity = repository.create();
        entity.username = data.username;
        entity.firstName = data.firstName ?? null;
        entity.lastName = data.lastName ?? null;
        entity.email = data.email;
        entity.externalIdentifier = data.externalIdentifier;
        entity.isEmailVerified = data.isEmailVerified;
        entity.locale = data.locale;
        return entity;
      });
      try {
        const saved = await repository.save(entities);
        if (saved.some((user) => user.isEmailVerified)) await recordSetupCompleted(manager);
        return saved.map(toUserRecord);
      } catch (error) {
        const field = takenIdentity(manager, error);
        if (field) throw new UserIdentityTakenError(field);
        throw error;
      }
    });
  }

  async updateUser(userId: number, patch: UserPatch, context?: TransactionContext): Promise<void> {
    // An undefined value leaves its column alone; an update that sets nothing is not sent at all.
    const changes = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
    if (Object.keys(changes).length === 0) return;
    if (patch.isEmailVerified !== true) {
      const manager = this.manager(context);
      try {
        await manager.getRepository(User).update(userId, changes);
      } catch (error) {
        // Only for a rename: an email change that is refused is handled by its caller, from the original error.
        if (patch.username !== undefined && takenIdentity(manager, error) === 'username') {
          throw new UserIdentityTakenError('username');
        }
        throw error;
      }
      return;
    }
    await this.tx.run(context, async (manager) => {
      const result = await manager.getRepository(User).update(userId, changes);
      if (result.affected) await recordSetupCompleted(manager);
    });
  }

  async claimFirstTimeSetupAccount(
    userId: number,
    identity: UserIdentity,
    context?: TransactionContext,
  ): Promise<boolean> {
    // Callers hold lockAccountCreation first: under READ COMMITTED a claim that waited for the row lock of a
    // concurrent claim re-checks only the row, while NOT EXISTS keeps its old snapshot and would let both through.
    const claim = await this.manager(context)
      .getRepository(User)
      .createQueryBuilder()
      .update(User)
      // A pending confirmation belongs to the identity: it is set aside with it, and comes back with it.
      .set({
        username: identity.username,
        email: identity.email,
        emailVerificationToken: null,
        emailVerificationTokenExpiresAt: null,
        // as with any change of the address: a link that is still out went to the old one
        passwordResetToken: null,
        passwordResetTokenExpiresAt: null,
      })
      .where('"id" = :id', { id: userId })
      .andWhere('"isEmailVerified" = :isEmailVerified', { isEmailVerified: false })
      .andWhere(
        'NOT EXISTS (SELECT 1 FROM "user" AS "other" WHERE "other"."id" != :id AND "other"."deletedAt" IS NULL)',
      )
      .execute();
    return claim.affected === 1;
  }

  async restoreFirstTimeSetupAccount(
    replacement: RegisteredAccount,
    original: FirstTimeSetupAccountSnapshot,
  ): Promise<boolean> {
    return this.tx.run(undefined, async (manager) => {
      const removed = await manager.delete(User, {
        id: replacement.id,
        email: replacement.email,
        isEmailVerified: false,
      });
      if (!removed.affected) return false;
      const { id, username, email, emailVerificationToken, emailVerificationTokenExpiresAt } = original;
      await manager
        .getRepository(User)
        .update(id, { username, email, emailVerificationToken, emailVerificationTokenExpiresAt });
      return true;
    });
  }

  async discardUser(user: RegisteredAccount, context?: TransactionContext): Promise<boolean> {
    return this.tx.run(context, async (manager) => {
      const removed = await manager.delete(User, { id: user.id, email: user.email, isEmailVerified: false });
      return !!removed.affected;
    });
  }

  async discardUnacceptedInvitations(userIds: number[]): Promise<void> {
    if (!userIds.length) return;
    await this.source.getRepository(User).delete({ id: In(userIds), isEmailVerified: false });
  }

  async consumeEmailVerificationToken(
    userId: number,
    storedToken: string,
    context?: TransactionContext,
  ): Promise<boolean> {
    return this.tx.run(context, async (manager) => {
      const result = await manager
        .getRepository(User)
        .update(
          { id: userId, emailVerificationToken: storedToken },
          { isEmailVerified: true, emailVerificationToken: null, emailVerificationTokenExpiresAt: null },
        );
      if (result.affected !== 1) return false;
      await recordSetupCompleted(manager);
      return true;
    });
  }

  async issuePasswordResetToken(userId: number, email: string, storedToken: string, expiresAt: Date): Promise<boolean> {
    const result = await this.source
      .getRepository(User)
      .update({ id: userId, email }, { passwordResetToken: storedToken, passwordResetTokenExpiresAt: expiresAt });
    return result.affected === 1;
  }

  async consumePasswordResetToken(userId: number, storedToken: string, context?: TransactionContext): Promise<boolean> {
    return this.tx.run(context, async (manager) => {
      const result = await manager.getRepository(User).update(
        { id: userId, passwordResetToken: storedToken },
        {
          passwordResetToken: null,
          passwordResetTokenExpiresAt: null,
          isEmailVerified: true,
          emailVerificationToken: null,
          emailVerificationTokenExpiresAt: null,
        },
      );
      if (result.affected !== 1) return false;
      await recordSetupCompleted(manager);
      return true;
    });
  }

  async revertEmailChange(userId: number, storedToken: string, previous: EmailChangeSnapshot): Promise<boolean> {
    const result = await this.source.getRepository(User).update(
      { id: userId, emailVerificationToken: storedToken },
      {
        email: previous.email,
        isEmailVerified: previous.isEmailVerified,
        emailVerificationToken: previous.emailVerificationToken,
        emailVerificationTokenExpiresAt: previous.emailVerificationTokenExpiresAt,
      },
    );
    return result.affected === 1;
  }

  async recordDeleteAccountRequest(userId: number, request: DeleteAccountRequest): Promise<void> {
    await this.source.getRepository(User).update(userId, {
      deleteAccountToken: request.tokenHash,
      deleteAccountTokenExpiresAt: request.expiresAt,
      deleteAccountRequestedAt: request.requestedAt,
    });
  }

  async findForDeletionConfirmation(email: string, tokenHash: string): Promise<UserRecord | null> {
    const repository = this.source.getRepository(User);
    const byEmail = await repository.findOne({ where: { email }, withDeleted: true });
    if (byEmail?.deleteAccountToken === tokenHash) return toUserRecord(byEmail);

    // The email is anonymized on deletion and may be reused: the retained token still identifies the confirmation.
    const byToken = await repository.findOne({
      where: { deleteAccountToken: tokenHash, deletedAt: Not(IsNull()) },
      withDeleted: true,
    });
    const found = byToken ?? byEmail;
    return found ? toUserRecord(found) : null;
  }

  async anonymizeUser(
    userId: number,
    identity: UserIdentity,
    context?: TransactionContext,
  ): Promise<AnonymizeUserOutcome> {
    return this.tx.run(context, async (manager) => {
      const repository = manager.getRepository(User);
      // Locked before anything of the person is read: a card or usage session being added right now is either found below
      // or finds the account deleted. FOR UPDATE, because an insert that references the user only waits for that.
      const user = await repository.findOne({
        where: { id: userId },
        withDeleted: true,
        lock: { mode: 'pessimistic_write' },
      });
      if (!user) return { outcome: 'not-found' };
      if (user.deletedAt) return { outcome: 'already-deleted' };

      const activeUsage = await manager
        .getRepository(ResourceUsage)
        .findOne({ where: { userId: user.id, endTime: IsNull() } });
      if (activeUsage) return { outcome: 'active-usage' };

      await this.retire(manager, [{ id: user.id, ...identity }]);
      return { outcome: 'anonymized', locale: user.locale };
    });
  }

  async anonymizeUsers(
    users: Array<UserIdentity & { id: number }>,
    context: TransactionContext,
  ): Promise<Array<{ id: number; locale: string }>> {
    if (!users.length) return [];
    const manager = this.manager(context);
    const accounts: Array<{ id: number; locale: string }> = await manager.query(
      `SELECT "id", "locale" FROM "user" WHERE "id" = ANY($1) AND "deletedAt" IS NULL ORDER BY "id" FOR UPDATE`,
      [users.map((user) => user.id)],
    );
    // Only now: starting a session locks the user's row too, so one that was being written is committed and seen here.
    const inUse = new Set(
      await this.findUserIdsWithActiveUsage(
        accounts.map((account) => account.id),
        context,
      ),
    );
    const retired = accounts.filter((account) => !inUse.has(account.id));
    const ids = new Set(retired.map((account) => account.id));
    await this.retire(
      manager,
      users.filter((user) => ids.has(user.id)),
    );
    return retired;
  }

  /** Removes the personal records of the accounts, renames them and soft-deletes them. */
  private async retire(manager: EntityManager, users: Array<UserIdentity & { id: number }>): Promise<void> {
    if (!users.length) return;
    const ids = users.map((user) => user.id);
    await removePersonalRecords(manager, ids);
    // One array per column: PostgreSQL takes at most 65535 parameters.
    await manager.query(
      `UPDATE "user" AS u SET
         "username" = v."username", "email" = v."email", "isEmailVerified" = false,
         "emailVerificationToken" = NULL, "emailVerificationTokenExpiresAt" = NULL,
         "passwordResetToken" = NULL, "passwordResetTokenExpiresAt" = NULL,
         "externalIdentifier" = NULL, "firstName" = NULL, "lastName" = NULL, "nfcKeySeedToken" = NULL,
         "lastUsernameChangeAt" = NULL, "updatedAt" = now(), "deletedAt" = now()
       FROM unnest($1::int[], $2::text[], $3::text[]) AS v("id", "username", "email")
       WHERE u."id" = v."id"`,
      [ids, users.map((user) => user.username), users.map((user) => user.email)],
    );
  }
}
