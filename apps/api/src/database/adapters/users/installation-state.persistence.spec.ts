import { ForbiddenException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AuthenticationType } from '@attraccess/application-models';
import { DataSource } from 'typeorm';
import { RbacService } from '../../../users-and-auth/rbac/rbac.service';
import { UserAccounts } from '../../../users-and-auth/users/accounts/user-accounts';
import { UserDirectory } from '../../../users-and-auth/users/directory/user-directory';
import { UserRegistrationService } from '../../../users-and-auth/users/user-registration.service';
import { UsersService } from '../../../users-and-auth/users/users.service';
import { PostgresDatabaseFixture } from '../postgres-database.test-fixture';
import { unitOfWorkFor } from '../shared-unit-of-work';
import { TransactionContextResolver } from '../transaction-context';
import { TypeOrmRbacStore } from './typeorm-rbac.store';
import { TypeOrmUserStore } from './typeorm-user.store';

jest.setTimeout(60_000);

const metrics = {
  usersRegisteredTotal: { inc: () => undefined },
  usersTotal: { inc: () => undefined, dec: () => undefined },
  usersPerLocale: { inc: () => undefined, dec: () => undefined },
};

/** The user services on a connection pool of their own, like one API instance. */
async function instanceOn(fixture: PostgresDatabaseFixture) {
  const source: DataSource = await fixture.open();
  const uow = unitOfWorkFor(source);
  const transactions = new TransactionContextResolver(source, uow);
  const store = new TypeOrmUserStore(source, transactions);
  const rbacStore = new TypeOrmRbacStore(source, transactions);
  const rbac = new RbacService(rbacStore, uow, new EventEmitter2(), null, { record: jest.fn() } as never);
  const license = { verifyLicense: jest.fn().mockResolvedValue(undefined) };
  const email = {
    assertSmtpConfigured: jest.fn().mockResolvedValue(undefined),
    sendVerificationEmail: jest.fn().mockResolvedValue(undefined),
  };
  // The mail limits have their own specs; here every test reuses the same addresses.
  const mailLimits = { takeMail: () => undefined, giveBack: () => undefined };
  const accounts = new UserAccounts(store, license as never, uow, metrics as never, rbac);
  const directory = new UserDirectory(store, accounts, email as never, uow, mailLimits as never);
  const users = new UsersService(
    store,
    license as never,
    email as never,
    uow,
    {} as never,
    metrics as never,
    rbac,
    accounts,
    directory,
    rbacStore,
  );
  const auth = {
    hashPassword: async () => 'hash',
    addAuthenticationDetails: async () => ({ id: 1 }),
    generateEmailVerificationToken: async (user: { id: number }, context?: never) => {
      const token = `token-${user.id}`;
      await store.updateUser(user.id, { emailVerificationToken: token }, context);
      return token;
    },
  };
  const registration = new UserRegistrationService(
    users,
    auth as never,
    email as never,
    { validate: async () => ({ ok: true }) } as never,
    { assertEmailDomainAllowed: async () => undefined } as never,
    { record: jest.fn() } as never,
    mailLimits as never,
  );
  return { source, uow, store, users, accounts, registration, email };
}

describe('the setup_completed record on real PostgreSQL', () => {
  let fixture: PostgresDatabaseFixture;
  let first: Awaited<ReturnType<typeof instanceOn>>;
  let second: Awaited<ReturnType<typeof instanceOn>>;

  const recorded = async (): Promise<boolean> =>
    (await first.source.query(`SELECT 1 FROM "setting" WHERE "parent" = 'installation' AND "key" = 'setup_completed'`))
      .length === 1;

  const accountRows = () =>
    first.source.query(
      `SELECT u."id", u."username", u."email", u."isEmailVerified", u."emailVerificationToken",
              u."deletedAt" IS NOT NULL AS "deleted",
              array_remove(array_agg(r."key" ORDER BY r."key"), NULL) AS "roles"
         FROM "user" u
         LEFT JOIN "user_role" ur ON ur."userId" = u."id"
         LEFT JOIN "role" r ON r."id" = ur."roleId"
        GROUP BY u."id" ORDER BY u."id"`,
    );

  const aUser = (username: string, isEmailVerified = false) => ({
    username,
    email: `${username}@example.com`,
    externalIdentifier: null,
    isEmailVerified,
  });

  const signUp = (on: typeof first, username: string, overwriteFirstTimeAdmin = false) =>
    on.registration.createOne({
      username,
      email: `${username}@example.com`,
      password: 'password',
      strategy: AuthenticationType.LOCAL_PASSWORD,
      overwriteFirstTimeAdmin,
    });

  const confirm = (on: typeof first, userId: number) =>
    on.users.consumeEmailVerificationToken(userId, `token-${userId}`);

  beforeAll(async () => {
    fixture = await PostgresDatabaseFixture.create();
    first = await instanceOn(fixture);
    second = await instanceOn(fixture);
  }, 60_000);

  afterAll(async () => {
    await fixture.close();
  });

  beforeEach(async () => {
    for (const table of ['user_role', 'authentication_detail', 'session', 'user', 'role', 'setting']) {
      await first.source.query(`DELETE FROM "${table}"`);
    }
    await first.source.query(
      `INSERT INTO "role" ("key", "name", "description", "isSystemManaged", "isDefault")
       VALUES ('administrator', 'Admin', '', true, false), ('member', 'Member', '', false, true)`,
    );
    jest.clearAllMocks();
  });

  it('gives the first registrant the administrator role and records nothing yet', async () => {
    await signUp(first, 'alice');

    expect(await accountRows()).toMatchObject([{ username: 'alice', roles: ['administrator'] }]);
    expect(await recorded()).toBe(false);
  });

  it('stays complete through later account changes, on every instance', async () => {
    const admin = await signUp(first, 'alice');
    await confirm(first, admin.id);
    const other = await signUp(first, 'other');
    await first.users.deleteOne(other.id);
    await first.users.changeEmail(admin.id, 'alice@new.example', { id: admin.id });
    const before = await accountRows();
    jest.clearAllMocks();

    for (const instance of [first, second, await instanceOn(fixture)]) {
      await expect(signUp(instance, 'bob', true)).rejects.toThrow(
        new ForbiddenException('First-time setup is already complete'),
      );
      expect(instance.email.sendVerificationEmail).not.toHaveBeenCalled();
    }
    expect(await accountRows()).toEqual(before);
  });

  it('still replaces the setup account before the first confirmation', async () => {
    await signUp(first, 'typo');
    await signUp(first, 'alice', true);

    expect((await accountRows()).filter((row: { deleted: boolean }) => !row.deleted)).toMatchObject([
      { username: 'alice', roles: ['administrator'] },
    ]);
    expect(await recorded()).toBe(false);
  });

  it('puts the setup account back, confirmation included, when the replacement mail fails', async () => {
    await signUp(first, 'typo');
    const before = await accountRows();
    first.email.sendVerificationEmail.mockRejectedValueOnce(new Error('mail down'));

    await expect(signUp(first, 'alice', true)).rejects.toThrow('mail down');

    expect(await accountRows()).toEqual(before);
    expect(await recorded()).toBe(false);
    expect(await confirm(first, before[0].id)).toBe(true);
  });

  it('leaves the setup open when the first registration fails', async () => {
    first.email.sendVerificationEmail.mockRejectedValueOnce(new Error('mail down'));

    await expect(signUp(first, 'alice')).rejects.toThrow('mail down');

    expect(await accountRows()).toEqual([]);
    expect(await recorded()).toBe(false);
  });

  it('records a confirmation in the same transaction', async () => {
    const admin = await signUp(first, 'alice');

    await expect(
      first.uow.run(async (scope) => {
        await first.store.consumeEmailVerificationToken(admin.id, `token-${admin.id}`, scope);
        expect(await first.store.isSetupCompleted(scope)).toBe(true);
        throw new Error('roll back');
      }),
    ).rejects.toThrow('roll back');

    expect(await accountRows()).toMatchObject([{ isEmailVerified: false }]);
    expect(await recorded()).toBe(false);
    expect(await confirm(first, admin.id)).toBe(true);
    expect(await recorded()).toBe(true);
  });

  it('records nothing for a confirmation that does not match', async () => {
    const admin = await signUp(first, 'alice');

    expect(await first.store.consumeEmailVerificationToken(admin.id, 'other')).toBe(false);
    expect(await recorded()).toBe(false);
  });

  it('records an account that is created as verified', async () => {
    await first.accounts.createOne(aUser('sso', true));

    expect(await recorded()).toBe(true);
  });

  it('records an update that marks an address as verified, once', async () => {
    const admin = await signUp(first, 'alice');

    await first.users.updateOne(admin.id, { isEmailVerified: true });
    await first.users.updateOne(admin.id, { isEmailVerified: true });

    expect(await recorded()).toBe(true);
  });

  it('records an account verified outside the application when its address changes', async () => {
    const admin = await signUp(first, 'alice');
    await first.source.query(`UPDATE "user" SET "isEmailVerified" = true WHERE "id" = $1`, [admin.id]);

    await first.users.changeEmail(admin.id, 'alice@new.example', { id: admin.id });

    expect(await recorded()).toBe(true);
  });

  it('grants no administrator role once recorded, also without any account', async () => {
    await first.store.recordSetupCompleted();

    await first.accounts.createOne(aUser('single'));
    await first.source.query(`DELETE FROM "user_role"`);
    await first.source.query(`DELETE FROM "user"`);
    await first.users.createMany([aUser('one'), aUser('two')], { grantAllPermissionsToFirst: true });

    expect(await accountRows()).toMatchObject([{ roles: ['member'] }, { roles: ['member'] }]);
  });

  it('refuses a claim that waited for a confirmation', async () => {
    const admin = await signUp(first, 'alice');
    let claim!: Promise<unknown>;

    await first.uow.run(async (scope) => {
      await first.store.consumeEmailVerificationToken(admin.id, `token-${admin.id}`, scope);
      claim = expect(signUp(second, 'bob', true)).rejects.toThrow(ForbiddenException);
      await untilWaitingForALock();
    });

    await claim;
    expect(await accountRows()).toMatchObject([{ username: 'alice', isEmailVerified: true, deleted: false }]);
  });

  it('refuses a confirmation that waited for a claim', async () => {
    const admin = await signUp(first, 'alice');
    let confirmation!: Promise<boolean>;

    await first.uow.run(async (scope) => {
      await first.accounts.releaseFirstTimeSetupAdminIdentifiers(scope);
      confirmation = confirm(second, admin.id);
      await untilWaitingForALock();
    });

    expect(await confirmation).toBe(false);
    expect(await recorded()).toBe(false);
  });

  /** Until another connection of this database waits for a lock. */
  async function untilWaitingForALock(): Promise<void> {
    const waiting = async () =>
      (
        await second.source.query(
          `SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        )
      ).length > 0;
    for (let attempt = 0; attempt < 500; attempt++) {
      if (await waiting()) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('Nothing waited for a lock');
  }
});
