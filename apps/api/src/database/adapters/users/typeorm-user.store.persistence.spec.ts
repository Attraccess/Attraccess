import {
  AuthenticationType,
  ResourceType,
  ResourceUsageAction,
  SSOProviderType,
  UserRoleSource,
  type NewUser,
} from '@attraccess/application-models';
import {
  AuthenticationDetail,
  DashboardPin,
  Resource,
  ResourceUsage,
  Role,
  Session,
  User,
  UserRole,
} from '@attraccess/database-entities';
import { DataSource } from 'typeorm';
import { publishedState } from '../../../resources/usage/sessions/published-state';
import { LIST_SORT_NAMES, LIST_SORT_NAMES_ASCENDING, readSortedPages } from '../list-sort-names.test-fixture';
import { isUniqueViolation } from '../../persistence-errors';
import { UserIdentityTakenError } from '../../../users-and-auth/users/user-store.port';
import { PostgresDatabaseFixture } from '../postgres-database.test-fixture';
import { unitOfWorkFor } from '../shared-unit-of-work';
import { TransactionContextResolver } from '../transaction-context';
import { TypeOrmUserStore } from './typeorm-user.store';

const storeFor = (source: DataSource) =>
  new TypeOrmUserStore(source, new TransactionContextResolver(source, unitOfWorkFor(source)));

const aNewUser = (username: string, overrides: Partial<NewUser> = {}): NewUser => ({
  username,
  email: `${username}@example.com`,
  externalIdentifier: null,
  isEmailVerified: false,
  locale: 'en',
  ...overrides,
});

describe('user store on real PostgreSQL', () => {
  let fixture: PostgresDatabaseFixture;
  let source: DataSource;
  let store: TypeOrmUserStore;

  beforeAll(async () => {
    fixture = await PostgresDatabaseFixture.create();
    source = await fixture.open();
    store = storeFor(source);
  }, 30_000);

  afterAll(async () => {
    await fixture.close();
  });

  beforeEach(async () => {
    // a table at a time: the schema comes from synchronize, so there are no cascades to rely on
    for (const table of [
      'session',
      'resource_usage',
      'resource',
      'user_role',
      'role',
      'authentication_detail',
      'user',
      'setting',
    ]) {
      await source.query(`DELETE FROM "${table}"`);
    }
  });

  describe('mapping', () => {
    it('inserts users in order and returns complete records with the column defaults', async () => {
      const saved = await store.insertUsers([aNewUser('first'), aNewUser('second', { locale: 'de' })]);

      expect(saved.map((user) => user.username)).toEqual(['first', 'second']);
      expect(saved[0]).toMatchObject({ firstName: null, lastName: null });
      const [named] = await store.insertUsers([aNewUser('named', { firstName: 'Ada', lastName: 'Lovelace' })]);
      expect(named).toMatchObject({ firstName: 'Ada', lastName: 'Lovelace' });
      expect(saved[1]).toMatchObject({
        email: 'second@example.com',
        locale: 'de',
        isEmailVerified: false,
        isDisabled: false,
        billingFactor: 100,
        creditBalance: 0,
        failedLoginAttempts: 0,
        emailVerificationToken: null,
        passwordResetToken: null,
        lockedUntil: null,
        deleteAccountToken: null,
        deletedAt: null,
      });
      expect(saved[0].id).toEqual(expect.any(Number));
      expect(saved[0].createdAt).toBeInstanceOf(Date);
    });

    it('finds by id, username and exact email; relations only when asked', async () => {
      const [user] = await store.insertUsers([aNewUser('alice'), aNewUser('a_btag')]);
      await source
        .getRepository(AuthenticationDetail)
        .save({ userId: user.id, type: AuthenticationType.LOCAL_PASSWORD });

      expect(await store.findUser({ id: user.id })).toMatchObject({ username: 'alice' });
      expect(await store.findUser({ username: 'alice' })).toMatchObject({ id: user.id });
      expect(await store.findUser({ email: 'alice@example.com' })).toMatchObject({ id: user.id });
      expect(await store.findUser({ email: 'a__tag@example.com' })).toBeNull();
      expect((await store.findUser({ id: user.id }))?.authenticationDetails).toBeUndefined();
      const withCredentials = await store.findUser({ id: user.id }, true);
      expect(withCredentials?.authenticationDetails).toEqual([
        {
          id: expect.any(Number),
          userId: user.id,
          type: AuthenticationType.LOCAL_PASSWORD,
          providerType: null,
          providerId: null,
          ssoSubject: null,
        },
      ]);
    });

    it('never maps a credential secret into a record', async () => {
      const [user] = await store.insertUsers([aNewUser('alice')]);
      await source.getRepository(AuthenticationDetail).save({
        userId: user.id,
        type: AuthenticationType.LOCAL_PASSWORD,
        password: 'bcrypt-hash',
        totpSecret: 'totp-secret',
      });

      const found = await store.findUser({ id: user.id }, true);

      expect(JSON.stringify(found)).not.toMatch(/bcrypt-hash|totp-secret/);
    });

    it('skips soft-deleted users and finds users by emails or usernames', async () => {
      const [alice, bob] = await store.insertUsers([aNewUser('alice'), aNewUser('bob')]);
      await source.getRepository(User).softDelete(bob.id);

      expect(await store.findUser({ id: bob.id })).toBeNull();
      expect((await store.findByEmailsOrUsernames(['alice@example.com'], [])).map((user) => user.id)).toEqual([
        alice.id,
      ]);
      expect(await store.findByEmailsOrUsernames([], ['bob'])).toEqual([]);
      expect(await store.findByEmailsOrUsernames([], [])).toEqual([]);
      expect(await store.countUsers()).toBe(1);
      expect(await store.countUsers({ excludingUserId: alice.id })).toBe(0);
    });

    it('finds the user bound to a single sign-on identity', async () => {
      const [alice] = await store.insertUsers([aNewUser('alice'), aNewUser('bob')]);
      await source.getRepository(AuthenticationDetail).save({
        userId: alice.id,
        type: AuthenticationType.SSO,
        providerType: SSOProviderType.OIDC,
        providerId: 3,
        ssoSubject: 'subject-1',
      });

      expect(await store.findUserBySso(SSOProviderType.OIDC, 3, 'subject-1')).toMatchObject({ id: alice.id });
      expect(await store.findUserBySso(SSOProviderType.OIDC, 3, 'other')).toBeNull();
      expect(await store.hasSsoCredential(alice.id)).toBe(true);
      expect(await store.hasSsoCredential(alice.id + 1)).toBe(false);
    });

    it('says so when a new username is taken, and leaves other refusals alone', async () => {
      const [anna] = await store.insertUsers([aNewUser('anna'), aNewUser('ben')]);

      await expect(store.updateUser(anna.id, { username: 'ben' })).rejects.toBeInstanceOf(UserIdentityTakenError);
      const emailRefusal = await store.updateUser(anna.id, { email: 'ben@example.com' }).catch((error) => error);
      expect(isUniqueViolation(emailRefusal)).toBe(true);
      await expect(store.findUser({ id: anna.id })).resolves.toMatchObject({ username: 'anna' });
    });

    it('changes only the defined columns, clears columns set to null and sends nothing for an empty patch', async () => {
      const [alice] = await store.insertUsers([aNewUser('alice')]);
      await store.updateUser(alice.id, { passwordResetToken: 'reset', locale: 'de' });

      await store.updateUser(alice.id, { passwordResetToken: null, locale: undefined });
      await store.updateUser(alice.id, {});

      expect(await store.findUser({ id: alice.id })).toMatchObject({ passwordResetToken: null, locale: 'de' });
    });
  });

  describe('listing', () => {
    let ids: Record<string, number>;
    beforeEach(async () => {
      const saved = await store.insertUsers([
        aNewUser('alice', { isEmailVerified: true }),
        aNewUser('bob'),
        aNewUser('carol'),
        aNewUser('dave', { email: 'ärger@example.com' }),
      ]);
      ids = Object.fromEntries(saved.map((user) => [user.username, user.id]));
      const roles = source.getRepository(Role);
      const [viewer, maker] = await roles.save([
        { key: 'viewer', name: 'Viewer', description: '', isSystemManaged: false, isDefault: false },
        { key: 'maker', name: 'Maker', description: '', isSystemManaged: false, isDefault: false },
      ]);
      const assign = (userId: number, roleId: number) =>
        source.getRepository(UserRole).save({ userId, roleId, source: UserRoleSource.MANUAL });
      await assign(ids['alice'], viewer.id);
      await assign(ids['alice'], maker.id);
      await assign(ids['bob'], viewer.id);
      const sso = (userId: number, providerId: number) =>
        source.getRepository(AuthenticationDetail).save({
          userId,
          type: AuthenticationType.SSO,
          providerType: SSOProviderType.OIDC,
          providerId,
          ssoSubject: `subject-${userId}-${providerId}`,
        });
      await sso(ids['carol'], 7);
      await sso(ids['dave'], 8);
      (ids as Record<string, number>)['viewer'] = viewer.id;
      (ids as Record<string, number>)['maker'] = maker.id;
    });

    const names = async (query: Partial<Parameters<TypeOrmUserStore['listUsers']>[0]> = {}) =>
      (await store.listUsers({ page: 1, limit: 10, ...query })).users.map((user) => user.username);

    it('orders by username and paginates with the total of all matches', async () => {
      expect(await names()).toEqual(['alice', 'bob', 'carol', 'dave']);
      const page = await store.listUsers({ page: 2, limit: 3 });
      expect(page.users.map((user) => user.username)).toEqual(['dave']);
      expect(page.total).toBe(4);
    });

    it('sorts by each whitelisted field in either direction, the id breaking ties, across pages', async () => {
      // Id order is alice, bob, carol, dave; every sort field below orders them differently from it and from each other.
      const users = source.getRepository(User);
      await users.update(ids['alice'], {
        firstName: 'Bert',
        email: 'c-alice@example.com',
        externalIdentifier: 'ext-3',
      });
      await users.update(ids['bob'], { email: 'd-bob@example.com', externalIdentifier: 'ext-1' });
      await users.update(ids['carol'], { firstName: 'Anna', email: 'b-carol@example.com' });
      await users.update(ids['dave'], { lastName: 'Cora', email: 'a-dave@example.com', externalIdentifier: 'ext-2' });

      expect(await names({ sortBy: 'id', sortDirection: 'asc' })).toEqual(['alice', 'bob', 'carol', 'dave']);
      expect(await names({ sortBy: 'id', sortDirection: 'desc' })).toEqual(['dave', 'carol', 'bob', 'alice']);
      // The display name: first and last name, else the username (bob), case-insensitively.
      expect(await names({ sortBy: 'name', sortDirection: 'asc' })).toEqual(['carol', 'alice', 'bob', 'dave']);
      expect(await names({ sortBy: 'name', sortDirection: 'desc' })).toEqual(['dave', 'bob', 'alice', 'carol']);
      expect(await names({ sortBy: 'email', sortDirection: 'asc' })).toEqual(['dave', 'carol', 'alice', 'bob']);
      expect(await names({ sortBy: 'email', sortDirection: 'desc' })).toEqual(['bob', 'alice', 'carol', 'dave']);
      // Users without an external identifier come last in both directions.
      expect(await names({ sortBy: 'externalIdentifier', sortDirection: 'asc' })).toEqual([
        'bob',
        'dave',
        'alice',
        'carol',
      ]);
      expect(await names({ sortBy: 'externalIdentifier', sortDirection: 'desc' })).toEqual([
        'alice',
        'dave',
        'bob',
        'carol',
      ]);
      // Ties are broken by the id in the sort's direction.
      expect(await names({ sortBy: 'isEmailVerified', sortDirection: 'desc' })).toEqual([
        'alice',
        'dave',
        'carol',
        'bob',
      ]);
      expect(await names({ sortBy: 'isEmailVerified' })).toEqual(['bob', 'carol', 'dave', 'alice']);
      const secondPage = await store.listUsers({ page: 2, limit: 3, sortBy: 'id', sortDirection: 'desc' });
      expect(secondPage.users.map((user) => user.username)).toEqual(['alice']);
    });

    describe('sorting text', () => {
      beforeEach(async () => {
        await source.query('DELETE FROM "authentication_detail"');
        await source.query('DELETE FROM "user_role"');
        await source.query('DELETE FROM "user"');
      });

      const usernames = (sortBy: 'name' | 'email' | 'externalIdentifier', sortDirection: 'asc' | 'desc') =>
        readSortedPages(async (paging) =>
          (await store.listUsers({ ...paging, sortBy, sortDirection })).users.map((user) => user.username),
        );

      it.each(['name', 'email', 'externalIdentifier'] as const)(
        'sorts %s ignoring case and accents, the id ordering equal values across pages',
        async (sortBy) => {
          for (const name of LIST_SORT_NAMES) {
            await store.insertUsers([aNewUser(name, { externalIdentifier: name })]);
          }

          expect(await usernames(sortBy, 'asc')).toEqual(LIST_SORT_NAMES_ASCENDING);
          expect(await usernames(sortBy, 'desc')).toEqual([...LIST_SORT_NAMES_ASCENDING].reverse());
        },
      );

      it('keeps users without an external identifier last, ordered by the id', async () => {
        for (const [username, externalIdentifier] of [
          ['none-1', null],
          ['b', 'Öl'],
          ['none-2', null],
          ['a', 'ohm'],
          ['none-3', null],
        ]) {
          await store.insertUsers([aNewUser(username, { externalIdentifier })]);
        }

        expect(await usernames('externalIdentifier', 'asc')).toEqual(['a', 'b', 'none-1', 'none-2', 'none-3']);
        expect(await usernames('externalIdentifier', 'desc')).toEqual(['b', 'a', 'none-3', 'none-2', 'none-1']);
      });

      it('sorts names by the first and the last name', async () => {
        await store.insertUsers([aNewUser('1', { firstName: 'Eva', lastName: 'Zoll' })]);
        await store.insertUsers([aNewUser('2', { firstName: 'eva', lastName: 'Özil' })]);
        await store.insertUsers([aNewUser('3', { firstName: 'Éva', lastName: 'Otto' })]);

        expect(await usernames('name', 'asc')).toEqual(['3', '2', '1']);
        expect(await usernames('name', 'desc')).toEqual(['1', '2', '3']);
      });
    });

    it('lists credentials with every user and roles only on request', async () => {
      const [alice] = (await store.listUsers({ page: 1, limit: 10 })).users;
      expect(alice.authenticationDetails).toEqual([]);
      expect(alice.userRoles).toBeUndefined();
      const withRoles = (await store.listUsers({ page: 1, limit: 10, includeRoles: true })).users;
      expect(withRoles[0].userRoles?.map((assignment) => assignment.role?.key).sort()).toEqual(['maker', 'viewer']);
    });

    it('filters by id list, role assignment and search, keeping the role filter when searching', async () => {
      expect(await names({ ids: [ids['bob'], ids['carol']] })).toEqual(['bob', 'carol']);
      expect(await names({ roleId: ids['viewer'] })).toEqual(['alice', 'bob']);
      expect(await names({ roleId: ids['viewer'], search: 'ali' })).toEqual(['alice']);
      expect(await names({ search: 'ARO' })).toEqual(['carol']);
    });

    it('finds users by first name, last name and both on the plain and the filtered path', async () => {
      await store.updateUser(ids['bob'], { firstName: 'Ada', lastName: 'Lovelace' });
      await store.updateUser(ids['carol'], { firstName: 'Grace', lastName: null });
      expect(await names({ search: 'ada' })).toEqual(['bob']);
      expect(await names({ search: 'LOVE' })).toEqual(['bob']);
      expect(await names({ search: 'ada lov' })).toEqual(['bob']);
      expect(await names({ search: 'grace' })).toEqual(['carol']);
      expect(await names({ search: 'bob' })).toEqual(['bob']);
      // the filtered path (emailVerified makes the query use role and provider filters)
      expect(await names({ search: 'ada lov', emailVerified: false })).toEqual(['bob']);
      expect(await names({ search: 'lovelace', emailVerified: true })).toEqual([]);
      expect(await names({ search: 'alice', emailVerified: true })).toEqual(['alice']);
    });

    it('sorts by display name, case-insensitively, then by id', async () => {
      await store.updateUser(ids['alice'], { firstName: 'zed', lastName: 'Zimmer' });
      await store.updateUser(ids['dave'], { firstName: 'Anna', lastName: null });
      await store.updateUser(ids['carol'], { firstName: '  ', lastName: null });
      // dave = "Anna", bob = "bob", carol (blank names) = "carol", alice = "zed Zimmer"
      expect(await names()).toEqual(['dave', 'bob', 'carol', 'alice']);
      expect(await names({ emailVerified: false })).toEqual(['dave', 'bob', 'carol']);
    });

    it('folds the email search term in JavaScript, including non-ASCII letters', async () => {
      expect(await names({ search: 'ÄRGER@Example.com', searchEmail: true })).toEqual(['dave']);
    });

    it('matches e-mail addresses only when the caller may read them (ATT-1449)', async () => {
      await source.getRepository(User).update(ids['bob'], { email: 'secret-mailbox@example.com' });
      expect(await names({ search: 'secret-mailbox' })).toEqual([]);
      expect(await names({ search: 'secret-mailbox', emailVerified: false })).toEqual([]);
      expect(await names({ search: 'secret-mailbox', searchEmail: true })).toEqual(['bob']);
      // Names still match without e-mail search.
      expect(await names({ search: 'bob' })).toEqual(['bob']);
    });

    it('requires any or every selected role and excludes roles', async () => {
      const both = [ids['viewer'], ids['maker']];
      expect(await names({ roleIds: [...both, ...both] })).toEqual(['alice', 'bob']);
      expect(await names({ roleIds: both, roleMatch: 'all' })).toEqual(['alice']);
      expect(await names({ excludeRoleIds: [ids['viewer']] })).toEqual(['carol', 'dave']);
    });

    it('filters by email verification status', async () => {
      expect(await names({ emailVerified: true })).toEqual(['alice']);
      expect(await names({ emailVerified: false })).toEqual(['bob', 'carol', 'dave']);
    });

    it('filters by single sign-on provider', async () => {
      expect(await names({ hasSsoProvider: true })).toEqual(['carol', 'dave']);
      expect(await names({ hasSsoProvider: false })).toEqual(['alice', 'bob']);
      expect(await names({ ssoProviderIds: [7, 7] })).toEqual(['carol']);
      expect(await names({ ssoProviderIds: [7, 8] })).toEqual(['carol', 'dave']);
      // duplicates count once, and one user can be bound to only one provider
      expect(await names({ ssoProviderIds: [7, 7], ssoProviderMatch: 'all' })).toEqual(['carol']);
      expect(await names({ ssoProviderIds: [7, 8], ssoProviderMatch: 'all' })).toEqual([]);
      expect(await names({ ssoProviderIds: [8], ssoProviderNone: true })).toEqual(['alice', 'bob', 'dave']);
      expect(await names({ ssoProviderNone: true })).toEqual(['alice', 'bob']);
      expect(await names({ excludeSsoProviderIds: [8, 8] })).toEqual(['alice', 'bob', 'carol']);
    });
  });

  describe('single-use tokens across independent connections', () => {
    let second: DataSource;
    let secondStore: TypeOrmUserStore;

    beforeAll(async () => {
      second = await fixture.open();
      secondStore = storeFor(second);
    });

    it.each(['verification', 'reset'] as const)(
      'lets exactly one of two racing %s token consumptions win, in every round',
      async (kind) => {
        for (let round = 0; round < 15; round++) {
          const [user] = await store.insertUsers([aNewUser(`racer${kind}${round}`)]);
          const token = `token-${kind}-${round}`;
          await store.updateUser(
            user.id,
            kind === 'verification'
              ? { emailVerificationToken: token, emailVerificationTokenExpiresAt: new Date(Date.now() + 60_000) }
              : { passwordResetToken: token, passwordResetTokenExpiresAt: new Date(Date.now() + 60_000) },
          );
          const consume = (target: TypeOrmUserStore) =>
            kind === 'verification'
              ? target.consumeEmailVerificationToken(user.id, token)
              : target.consumePasswordResetToken(user.id, token);

          const outcomes = await Promise.all([
            consume(store),
            consume(secondStore),
            consume(store),
            consume(secondStore),
          ]);

          expect(outcomes.filter(Boolean)).toHaveLength(1);
          const after = await store.findUser({ id: user.id });
          if (kind === 'verification') {
            expect(after).toMatchObject({ isEmailVerified: true, emailVerificationToken: null });
          } else {
            // the link went to that address, so using it verifies the address
            expect(after).toMatchObject({
              passwordResetToken: null,
              passwordResetTokenExpiresAt: null,
              isEmailVerified: true,
            });
          }
        }
      },
      60_000,
    );

    it('refuses a token that was replaced or never issued', async () => {
      const [user] = await store.insertUsers([aNewUser('alice')]);
      await store.updateUser(user.id, { emailVerificationToken: 'current' });

      expect(await store.consumeEmailVerificationToken(user.id, 'stale')).toBe(false);
      expect(await store.consumePasswordResetToken(user.id, 'anything')).toBe(false);
      expect(await store.findUser({ id: user.id })).toMatchObject({
        isEmailVerified: false,
        emailVerificationToken: 'current',
      });
    });

    it('rolls a consumption back with the unit of work it joined', async () => {
      const [user] = await store.insertUsers([aNewUser('alice')]);
      await store.updateUser(user.id, { passwordResetToken: 'reset' });
      const uow = unitOfWorkFor(source);

      await expect(
        uow.run(async (scope) => {
          expect(await store.consumePasswordResetToken(user.id, 'reset', scope)).toBe(true);
          throw new Error('later step failed');
        }),
      ).rejects.toThrow('later step failed');

      expect(await store.findUser({ id: user.id })).toMatchObject({ passwordResetToken: 'reset' });
    });
  });

  describe('email change compensation', () => {
    it('puts back the previous email only while the issued token is still current', async () => {
      const [user] = await store.insertUsers([aNewUser('alice', { isEmailVerified: true })]);
      const previous = {
        email: 'alice@example.com',
        isEmailVerified: true,
        emailVerificationToken: null,
        emailVerificationTokenExpiresAt: null,
      };
      await store.updateUser(user.id, {
        email: 'new@example.com',
        isEmailVerified: false,
        emailVerificationToken: 't1',
      });

      await store.updateUser(user.id, { emailVerificationToken: 't2' });
      expect(await store.revertEmailChange(user.id, 't1', previous)).toBe(false);
      expect(await store.findUser({ id: user.id })).toMatchObject({ email: 'new@example.com' });

      expect(await store.revertEmailChange(user.id, 't2', previous)).toBe(true);
      expect(await store.findUser({ id: user.id })).toMatchObject({
        email: 'alice@example.com',
        isEmailVerified: true,
        emailVerificationToken: null,
      });
    });
  });

  describe('first-time setup and discarding', () => {
    it('claims the sole unverified account once and refuses when anything else is active', async () => {
      const [setup] = await store.insertUsers([aNewUser('setup')]);
      const identity = { username: 'first-time-setup-1-x', email: 'first-time-setup-1-x@deleted.local' };

      expect(await store.claimFirstTimeSetupAccount(setup.id, identity)).toBe(true);
      expect(await store.findUser({ id: setup.id })).toMatchObject({ username: identity.username });

      const [other] = await store.insertUsers([aNewUser('other')]);
      expect(await store.claimFirstTimeSetupAccount(setup.id, identity)).toBe(false);

      await store.discardUser(other);
      await store.updateUser(setup.id, { isEmailVerified: true });
      expect(await store.claimFirstTimeSetupAccount(setup.id, identity)).toBe(false);
    });

    it('restores the first-time setup identity and removes the replacement together', async () => {
      const [setup, replacement] = await store.insertUsers([aNewUser('setup'), aNewUser('replacement')]);

      await store.restoreFirstTimeSetupAccount(replacement, {
        id: setup.id,
        username: 'original',
        email: 'original@example.com',
        emailVerificationToken: null,
        emailVerificationTokenExpiresAt: null,
      });

      expect((await store.findFirstUser())?.username).toBe('original');
      expect(await store.countUsers()).toBe(1);
    });

    it('neither discards nor replaces a user that is in use by now', async () => {
      const [setup, verified] = await store.insertUsers([
        aNewUser('setup'),
        aNewUser('verified', { isEmailVerified: true }),
      ]);

      expect(await store.discardUser(verified)).toBe(false);
      expect(await store.discardUser({ id: setup.id, email: 'other@example.com' })).toBe(false);
      expect(
        await store.restoreFirstTimeSetupAccount(verified, {
          id: setup.id,
          username: 'original',
          email: 'original@example.com',
          emailVerificationToken: null,
          emailVerificationTokenExpiresAt: null,
        }),
      ).toBe(false);

      expect((await source.getRepository(User).find({ order: { id: 'ASC' } })).map((user) => user.username)).toEqual([
        'setup',
        'verified',
      ]);
    });

    it('discards only unaccepted invitations', async () => {
      const [pending, accepted] = await store.insertUsers([
        aNewUser('pending'),
        aNewUser('accepted', { isEmailVerified: true }),
      ]);

      await store.discardUnacceptedInvitations([pending.id, accepted.id]);
      await store.discardUnacceptedInvitations([]);

      expect((await source.getRepository(User).find()).map((user) => user.username)).toEqual(['accepted']);
    });

    it('does not keep an inserted user when the unit of work it joined fails', async () => {
      const uow = unitOfWorkFor(source);

      await expect(
        uow.run(async (scope) => {
          await store.insertUser(aNewUser('ghost'), scope);
          expect(await store.findUser({ username: 'ghost' }, false, scope)).not.toBeNull();
          throw new Error('role assignment failed');
        }),
      ).rejects.toThrow('role assignment failed');

      expect(await store.findUser({ username: 'ghost' })).toBeNull();
    });
  });

  describe('self deletion', () => {
    const identity = { username: 'deleted-user-x', email: 'deleted-user-x@deleted.local' };

    it('anonymizes the account, drops credentials and sessions and retains the confirmation token', async () => {
      const [user] = await store.insertUsers([aNewUser('leaver', { externalIdentifier: 'ext' })]);
      await source
        .getRepository(AuthenticationDetail)
        .save({ userId: user.id, type: AuthenticationType.LOCAL_PASSWORD });
      await source
        .getRepository(Session)
        .save({ token: 'session-token', userId: user.id, expiresAt: new Date(Date.now() + 1000) });
      await source
        .getRepository(DashboardPin)
        .insert({ userId: user.id, itemType: 'page', itemId: '/projects', position: 0 });
      await store.recordDeleteAccountRequest(user.id, {
        tokenHash: 'hashed',
        expiresAt: new Date(Date.now() + 60_000),
        requestedAt: new Date(),
      });
      await store.updateUser(user.id, {
        emailVerificationToken: 'v',
        passwordResetToken: 'p',
        firstName: 'Ada',
        lastName: 'Lovelace',
      });

      expect(await store.anonymizeUser(user.id, identity)).toEqual({ outcome: 'anonymized', locale: 'en' });

      expect(await source.getRepository(AuthenticationDetail).count()).toBe(0);
      expect(await source.getRepository(Session).count()).toBe(0);
      // The soft-deleted row stays, so the database never cascades to the pins.
      expect(await source.getRepository(DashboardPin).count()).toBe(0);
      expect(await store.findUser({ id: user.id })).toBeNull();
      const retained = await source.getRepository(User).findOne({ where: { id: user.id }, withDeleted: true });
      expect(retained).toMatchObject({
        ...identity,
        isEmailVerified: false,
        externalIdentifier: null,
        firstName: null,
        lastName: null,
        emailVerificationToken: null,
        passwordResetToken: null,
        deleteAccountToken: 'hashed',
      });
      expect(retained?.deletedAt).toBeInstanceOf(Date);
      expect(await store.anonymizeUser(user.id, identity)).toEqual({ outcome: 'already-deleted' });
      expect(await store.anonymizeUser(user.id + 100, identity)).toEqual({ outcome: 'not-found' });
    });

    it('refuses while the user has a running usage session and changes nothing', async () => {
      const [user] = await store.insertUsers([aNewUser('busy')]);
      const resource = await source.getRepository(Resource).save({ name: 'Lathe', type: ResourceType.Machine });
      await source.getRepository(ResourceUsage).save({
        ...publishedState,
        usageAction: ResourceUsageAction.Usage,
        resourceId: resource.id,
        userId: user.id,
        startTime: new Date(),
      });

      expect(await store.anonymizeUser(user.id, identity)).toEqual({ outcome: 'active-usage' });
      expect(await store.findUser({ id: user.id })).toMatchObject({ username: 'busy' });
    });

    it('anonymizes many accounts at once and leaves alone who is in a session, deleted or not named', async () => {
      const [first, busy, gone, second, other] = await store.insertUsers(
        ['first', 'busy', 'gone', 'second', 'other'].map((name) => aNewUser(name, { externalIdentifier: name })),
      );
      for (const user of [first, busy, second, other]) {
        await source
          .getRepository(AuthenticationDetail)
          .save({ userId: user.id, type: AuthenticationType.LOCAL_PASSWORD });
        await source
          .getRepository(Session)
          .save({ token: `token-${user.id}`, userId: user.id, expiresAt: new Date(Date.now() + 60_000) });
        await source
          .getRepository(DashboardPin)
          .insert({ userId: user.id, itemType: 'page', itemId: '/projects', position: 0 });
      }
      const resource = await source.getRepository(Resource).save({ name: 'Lathe', type: ResourceType.Machine });
      await source.getRepository(ResourceUsage).save({
        ...publishedState,
        usageAction: ResourceUsageAction.Usage,
        resourceId: resource.id,
        userId: busy.id,
        startTime: new Date(),
      });
      await store.anonymizeUser(gone.id, identity);
      await store.updateUser(first.id, { firstName: 'Ada', passwordResetToken: 'p' });
      const newIdentity = (id: number) => ({ id, username: `deleted-${id}`, email: `deleted-${id}@deleted.local` });

      const retired = await unitOfWorkFor(source).run((scope) =>
        store.anonymizeUsers(
          [second, gone, busy, first].map((user) => newIdentity(user.id)),
          scope,
        ),
      );

      expect(retired).toEqual([first, second].map((user) => ({ id: user.id, locale: 'en' })));
      for (const user of [first, second]) {
        const row = await source.getRepository(User).findOne({ where: { id: user.id }, withDeleted: true });
        expect(row).toMatchObject({
          ...newIdentity(user.id),
          isEmailVerified: false,
          externalIdentifier: null,
          firstName: null,
          passwordResetToken: null,
          deletedAt: expect.any(Date),
        });
      }
      const left = [busy.id, other.id];
      expect((await source.getRepository(User).find({ order: { id: 'ASC' } })).map((row) => row.id)).toEqual(left);
      for (const entity of [AuthenticationDetail, Session, DashboardPin]) {
        const rows = await source.getRepository<{ userId: number }>(entity).find();
        expect(rows.map((row) => row.userId).sort((a, b) => a - b)).toEqual(left);
      }
    });

    it('finds the confirmation by email, or by the retained token once the email was anonymized and reused', async () => {
      const [leaver, other] = await store.insertUsers([aNewUser('leaver'), aNewUser('other')]);
      await store.recordDeleteAccountRequest(leaver.id, {
        tokenHash: 'hashed:tok',
        expiresAt: new Date(Date.now() + 60_000),
        requestedAt: new Date(),
      });

      expect(await store.findForDeletionConfirmation('leaver@example.com', 'hashed:tok')).toMatchObject({
        id: leaver.id,
        deleteAccountToken: 'hashed:tok',
      });

      await store.anonymizeUser(leaver.id, identity);
      await store.updateUser(other.id, { email: 'leaver@example.com' });

      const found = await store.findForDeletionConfirmation('leaver@example.com', 'hashed:tok');
      expect(found).toMatchObject({ id: leaver.id });
      expect(found?.deletedAt).toBeInstanceOf(Date);
      expect(await store.findForDeletionConfirmation('nobody@example.com', 'unknown')).toBeNull();
    });
  });
});
