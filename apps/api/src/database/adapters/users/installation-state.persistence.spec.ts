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
import type { TransactionScope } from '../../unit-of-work';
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
  const tokenHash = { hashToken: (token: string) => `hashed:${token}` };
  const directory = new UserDirectory(store, accounts, email as never, uow, mailLimits as never, tokenHash as never);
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
      const emailVerificationTokenExpiresAt = new Date('2030-01-01T00:00:00Z');
      await store.updateUser(user.id, { emailVerificationToken: token, emailVerificationTokenExpiresAt }, context);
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
              u."emailVerificationTokenExpiresAt",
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

  const aNewUser = (username: string, isEmailVerified: boolean) => ({
    ...aUser(username, isEmailVerified),
    locale: 'en',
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

  it('keeps the record on every instance', async () => {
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

  /** Mail that arrives and is used, while the mail server still reports a failure. */
  const confirmedDespiteMailFailure = async (user: { id: number }) => {
    expect(await confirm(second, user.id)).toBe(true);
    throw new Error('mail down');
  };

  it('keeps a first registration that is confirmed before its mail fails', async () => {
    first.email.sendVerificationEmail.mockImplementationOnce(confirmedDespiteMailFailure);

    await signUp(first, 'alice');

    expect(await accountRows()).toMatchObject([
      { username: 'alice', isEmailVerified: true, roles: ['administrator'], deleted: false },
    ]);
    expect(await recorded()).toBe(true);
  });

  it('keeps a first registration that has another address before its mail fails', async () => {
    first.email.sendVerificationEmail.mockImplementationOnce(async (user: { id: number }) => {
      await confirm(second, user.id);
      await second.users.changeEmail(user.id, 'alice@new.example', { id: user.id });
      throw new Error('mail down');
    });

    await signUp(first, 'alice');

    expect(await accountRows()).toMatchObject([
      { username: 'alice', email: 'alice@new.example', roles: ['administrator'], deleted: false },
    ]);
  });

  it('keeps a replacement that is confirmed before its mail fails', async () => {
    await signUp(first, 'typo');
    first.email.sendVerificationEmail.mockImplementationOnce(confirmedDespiteMailFailure);

    await signUp(first, 'alice', true);

    expect((await accountRows()).filter((row: { deleted: boolean }) => !row.deleted)).toMatchObject([
      { username: 'alice', isEmailVerified: true, roles: ['administrator'] },
    ]);
    expect(await recorded()).toBe(true);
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

  it.each<[string, (on: typeof first, userId: number, scope: TransactionScope) => Promise<unknown>]>([
    ['a verified insert', (on, _userId, scope) => on.store.insertUser(aNewUser('sso', true), scope)],
    ['a verifying update', (on, userId, scope) => on.store.updateUser(userId, { isEmailVerified: true }, scope)],
    [
      'an account that was verified outside the application',
      (on, userId) => on.users.changeEmail(userId, 'alice@new.example', { id: userId }),
    ],
  ])('records %s in the same transaction', async (_name, write) => {
    const admin = await signUp(first, 'alice');
    await first.source.query(`UPDATE "user" SET "isEmailVerified" = true WHERE "id" = $1`, [admin.id]);

    await expect(
      first.uow.run(async (scope) => {
        await write(first, admin.id, scope);
        expect(await first.store.isSetupCompleted(scope)).toBe(true);
        throw new Error('roll back');
      }),
    ).rejects.toThrow('roll back');

    expect(await recorded()).toBe(false);
  });

  it('records nothing for an update without a matching account', async () => {
    await first.store.updateUser(4711, { isEmailVerified: true });

    expect(await recorded()).toBe(false);
  });

  it('records nothing while no address was ever verified', async () => {
    const admin = await signUp(first, 'alice');

    await first.users.changeEmail(admin.id, 'alice@new.example', { id: admin.id });

    expect(await recorded()).toBe(false);
  });

  it('records an account that was verified outside the application', async () => {
    const admin = await signUp(first, 'alice');
    await first.source.query(`UPDATE "user" SET "isEmailVerified" = true WHERE "id" = $1`, [admin.id]);

    await first.users.changeEmail(admin.id, 'alice@new.example', { id: admin.id });

    expect(await recorded()).toBe(true);
  });

  it('assigns the default roles to a single first account once recorded', async () => {
    await first.store.recordSetupCompleted();

    await first.accounts.createOne(aUser('single'));

    expect(await accountRows()).toMatchObject([{ roles: ['member'] }]);
  });

  it('assigns the default roles to several first accounts once recorded', async () => {
    await first.store.recordSetupCompleted();

    await first.users.createMany([aUser('one'), aUser('two')], { grantAllPermissionsToFirst: true });

    expect(await accountRows()).toMatchObject([{ roles: ['member'] }, { roles: ['member'] }]);
  });

  it('assigns the administrator role to the first of several accounts without the record', async () => {
    await first.users.createMany([aUser('one'), aUser('two')], { grantAllPermissionsToFirst: true });

    expect(await accountRows()).toMatchObject([{ roles: ['administrator'] }, { roles: ['member'] }]);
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

  it('refuses a claim when the record is written while it runs', async () => {
    const admin = await signUp(first, 'alice');
    const findFirstUser = second.store.findFirstUser.bind(second.store);
    jest.spyOn(second.store, 'findFirstUser').mockImplementationOnce(async (context) => {
      await confirm(first, admin.id);
      await first.users.changeEmail(admin.id, 'alice@new.example', { id: admin.id });
      return findFirstUser(context);
    });

    await expect(signUp(second, 'bob', true)).rejects.toThrow(ForbiddenException);

    expect(await accountRows()).toMatchObject([
      { username: 'alice', email: 'alice@new.example', roles: ['administrator'], deleted: false },
    ]);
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
