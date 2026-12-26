import { Resource, ResourceUsage, User } from '@attraccess/database-entities';
import { SSOProviderType } from '@attraccess/application-models';
import { SsoAccountResolver } from './auth/sso/account-resolution/sso-account-resolver.service';
import { SessionService } from './auth/session.service';
import { SSOLinkTokenService } from './auth/sso/link-token.service';
import { MetricsService } from '../metrics/metrics.service';
import { USER_STORE, type UserStore } from './users/user-store.port';
import {
  NEW_PASSWORD,
  PASSWORD,
  startSsoReleaseApp,
  type SsoReleaseApp,
} from '../test-utils/sso-account-release.test-fixture';

jest.setTimeout(90_000);

// ATT-1852: the users of a deleted provider are kept with a way to sign in, or deleted.
describe('deleting an SSO provider with users', () => {
  let t: SsoReleaseApp;
  let adminId: number;
  let token: string;

  const remove = (query: Record<string, string> = {}, auth = token) =>
    t.http().delete('/auth/sso/providers/5').set('Authorization', auth).query(query);
  const impact = async (auth = token) =>
    (await t.http().get('/auth/sso/providers/5/role-impact').set('Authorization', auth).expect(200)).body;
  const providerIds = async () =>
    (await t.database.query('SELECT "id" FROM "sso_provider" ORDER BY 1')).map((row: { id: number }) => row.id);
  const deleted = async (id: number) =>
    !!(await t.database.getRepository(User).findOne({ where: { id }, withDeleted: true }))?.deletedAt;
  const resetPassword = async (userId: number, resetToken: string) =>
    t
      .http()
      .post(`/users/${userId}/change-password-by-token`)
      .send({ token: resetToken, password: NEW_PASSWORD })
      .expect(201);
  const nobodyKept = { self: 0, missingPermissions: 0, activeSession: 0, lastAdministrator: 0 };
  /** The last administrators sign in with the provider; the actor holds their permissions without being one. */
  const managerBesidesAdministrators = async () => {
    await t.role('manager', ['system.sso.manage', 'users.read', 'users.update', 'users.delete', 'users.roles.manage']);
    await t.createUser('manager', { role: 'manager' });
    await t.database.query('DELETE FROM "user_role" WHERE "userId" = $1', [adminId]);
    return t.bearer('manager');
  };
  const startSession = async (userId: number) => {
    const resource = await t.database.getRepository(Resource).save({ name: 'Laser', type: 'machine' } as Resource);
    await t.database
      .getRepository(ResourceUsage)
      .save({ resourceId: resource.id, userId, startTime: new Date(), usageAction: 'usage' } as ResourceUsage);
  };

  beforeAll(async () => {
    t = await startSsoReleaseApp();
  });

  afterAll(async () => {
    await t.close();
  });

  beforeEach(async () => {
    await t.reset();
    adminId = await t.createUser('admin', { role: 'administrator' });
    token = await t.bearer('admin');
  });

  it('refuses without a choice while users sign in with the provider, and changes nothing', async () => {
    const userId = await t.createUser('ada', { providerId: 5 });

    const refused = await remove();

    expect([refused.status, refused.body.message]).toEqual([409, 'SSO_USER_HANDLING_REQUIRED']);
    expect(await providerIds()).toEqual([5, 9]);
    expect(await t.links()).toEqual([userId]);
  });

  it('needs no choice without users', async () => {
    await t.createUser('ada', { providerId: 9 });

    expect(await impact()).toMatchObject({ linkedUserCount: 0, ownAccountLinked: false });
    await remove().expect(200);

    expect(await providerIds()).toEqual([9]);
    expect(await t.links()).toHaveLength(1);
  });

  it('"keep" frees the users, who set a password with the emailed link and sign in', async () => {
    const adaId = await t.createUser('ada', { providerId: 5 });
    const offId = await t.createUser('off', { providerId: 5 });
    await t.database.query('UPDATE "user" SET "isDisabled" = true WHERE "id" = $1', [offId]);

    const response = await remove({ userHandling: 'keep' }).expect(200);
    await t.mails();

    expect(response.body).toEqual({ keptUsers: 2, deletedUsers: 0, keptReasons: nobodyKept, emailSent: true });
    expect(await providerIds()).toEqual([9]);
    expect(await t.links()).toEqual([]);
    expect(t.mail.removed.map((mail) => mail.to)).toEqual(['ada@example.com']);
    await resetPassword(adaId, t.mail.removed[0].token as string);
    expect((await t.signIn('ada', NEW_PASSWORD)).status).toBe(201);
    const [event] = await t.audited('sso.provider.deleted');
    expect(JSON.parse((event.details as { users: string }).users)).toEqual({
      handling: 'keep',
      linked: 2,
      kept: 2,
      deleted: 0,
    });
  });

  it('lets a user whose address the provider never verified sign in after setting a password', async () => {
    const adaId = await t.createUser('ada', { providerId: 5, isEmailVerified: false });
    await remove({ userHandling: 'keep' }).expect(200);
    await t.mails();

    await resetPassword(adaId, t.mail.removed[0].token as string);

    expect((await t.signIn('ada', NEW_PASSWORD)).status).toBe(201);
  });

  it('answers before the emails are sent, and a refused one does not stop the others', async () => {
    for (const name of ['ada', 'bob', 'cem']) await t.createUser(name, { providerId: 5 });
    t.mail.refused.push('ada@example.com');
    let release!: () => void;
    t.mail.held = new Promise<void>((resolve) => (release = resolve));

    await remove({ userHandling: 'keep' }).expect(200);
    expect(t.mail.removed).toEqual([]);
    release();
    await t.mails();

    expect(t.mail.removed.map((mail) => mail.to)).toEqual(['bob@example.com', 'cem@example.com']);
    expect(await t.links()).toEqual([]);
  });

  it('needs no second database connection while it holds the locks, however many wait for them', async () => {
    const [adaId, busyId] = [
      await t.createUser('ada', { providerId: 5 }),
      await t.createUser('busy', { providerId: 5 }),
    ];
    await startSession(busyId);
    const { max } = (t.database.driver as unknown as { master: { options: { max: number } } }).master.options;
    const taken = await Promise.all(
      Array.from({ length: max - 1 }, async () => {
        const runner = t.database.createQueryRunner();
        await runner.connect();
        return runner;
      }),
    );
    try {
      await remove({ userHandling: 'delete' }).expect(200);
    } finally {
      await Promise.all(taken.map((runner) => runner.release()));
    }

    expect([await deleted(adaId), await deleted(busyId)]).toEqual([true, false]);
  });

  it('lets a freed user ask for a reset, takes a password from an administrator and links a new provider', async () => {
    const adaId = await t.createUser('ada', { providerId: 5 });
    await remove({ userHandling: 'keep' }).expect(200);

    await t.http().post('/users/reset-password').send({ email: 'ada@example.com' }).expect(201);
    await t.mails();
    expect(t.mail.reset.map((mail) => mail.to)).toEqual(['ada@example.com']);

    await t
      .http()
      .post(`/users/${adaId}/password`)
      .set('Authorization', token)
      .send({ password: PASSWORD })
      .expect(201);
    const identity = { providerType: SSOProviderType.OIDC, providerId: 9 };
    const linkToken = await t.app
      .get(SSOLinkTokenService)
      .issue({ ...identity, email: 'ada@example.com', ssoSubject: 'new-subject' });
    await t.http().post('/auth/sso/link-account').send({ linkToken, password: PASSWORD }).expect(201);
    const signedIn = await t.app
      .get(SsoAccountResolver)
      .resolveSsoUser({ ...identity, subject: 'new-subject', email: 'ada@example.com', emailVerified: true });
    expect(signedIn.user.id).toBe(adaId);
  });

  describe('"delete"', () => {
    it('deletes the users and records each of them', async () => {
      const adaId = await t.createUser('ada', { providerId: 5 });
      const bobId = await t.createUser('bob', { providerId: 5 });
      const cleared = jest.spyOn(t.app.get(SessionService), 'removeSessionsOfDeletedUser');

      const response = await remove({ userHandling: 'delete' }).expect(200);
      await t.mails();

      expect(response.body).toEqual({ keptUsers: 0, deletedUsers: 2, keptReasons: nobodyKept, emailSent: false });
      const [event] = await t.audited('sso.provider.deleted');
      expect(JSON.parse((event.details as { users: string }).users)).toEqual({
        handling: 'delete',
        linked: 2,
        kept: 0,
        deleted: 2,
      });
      expect([await deleted(adaId), await deleted(bobId)]).toEqual([true, true]);
      expect(await t.links()).toEqual([]);
      expect(t.mail.removed).toEqual([]);
      expect((await t.audited('identity.user_deleted')).map((event) => event.subjectId).sort()).toEqual(
        [adaId, bobId].sort(),
      );
      expect(cleared.mock.calls.flat().sort()).toEqual([adaId, bobId].sort());
    });

    it('records every deletion before it clears sessions, and asks a failing session store only once', async () => {
      for (const name of ['ada', 'bob', 'cem']) await t.createUser(name, { providerId: 5 });
      const recorded: number[] = [];
      const cleared = jest.spyOn(t.app.get(SessionService), 'removeSessionsOfDeletedUser');
      cleared.mockClear();
      cleared.mockImplementation(async () => {
        recorded.push((await t.audited('identity.user_deleted')).length);
        return false;
      });
      try {
        await remove({ userHandling: 'delete' }).expect(200);
      } finally {
        cleared.mockRestore();
      }

      expect(recorded).toEqual([3]);
    });

    it('keeps, frees and emails the own account, users with more permissions and users in a session', async () => {
      await t.link(adminId);
      await t.role('more', ['x.more']);
      const strongerId = await t.createUser('stronger', { providerId: 5, role: 'more' });
      const busyId = await t.createUser('busy', { providerId: 5 });
      await startSession(busyId);
      const goneId = await t.createUser('gone', { providerId: 5 });

      expect(await impact()).toMatchObject({
        linkedUserCount: 4,
        ownAccountLinked: true,
        emailConfigured: true,
        mayDeleteUsers: true,
        deletableUserCount: 1,
        keptUsers: { self: 1, missingPermissions: 1, activeSession: 1, lastAdministrator: 0 },
      });
      const response = await remove({ userHandling: 'delete' }).expect(200);
      await t.mails();

      expect(response.body).toEqual({
        keptUsers: 3,
        deletedUsers: 1,
        keptReasons: { ...nobodyKept, self: 1, missingPermissions: 1, activeSession: 1 },
        emailSent: true,
      });
      expect(await Promise.all([adminId, strongerId, busyId, goneId].map(deleted))).toEqual([
        false,
        false,
        false,
        true,
      ]);
      expect(await t.links()).toEqual([]);
      expect(t.mail.removed.map((mail) => mail.to).sort()).toEqual([
        'admin@example.com',
        'busy@example.com',
        'stronger@example.com',
      ]);
      // the acting administrator stays signed in
      await t.http().get('/users/me').set('Authorization', token).expect(200);
    });

    it('leaves one enabled administrator when all of them sign in with the provider', async () => {
      const manager = await managerBesidesAdministrators();
      const firstId = await t.createUser('first', { providerId: 5, role: 'administrator' });
      const secondId = await t.createUser('second', { providerId: 5, role: 'administrator' });

      expect(await impact(manager)).toMatchObject({ deletableUserCount: 1, keptUsers: { lastAdministrator: 1 } });
      const response = await remove({ userHandling: 'delete' }, manager).expect(200);
      await t.mails();

      expect(response.body).toMatchObject({
        keptUsers: 1,
        deletedUsers: 1,
        keptReasons: { ...nobodyKept, lastAdministrator: 1 },
      });
      expect([await deleted(firstId), await deleted(secondId)]).toEqual([false, true]);
      expect(await t.links()).toEqual([]);
      expect(t.mail.removed.map((mail) => mail.to)).toEqual(['first@example.com']);
    });

    it('leaves the kept administrator the role when the provider gave it and the roles are deleted', async () => {
      const manager = await managerBesidesAdministrators();
      const ids = [await t.createUser('first', { providerId: 5 }), await t.createUser('second', { providerId: 5 })];
      for (const id of ids) await t.assignFromProvider(id, 'administrator');

      await remove({ userHandling: 'delete', roleHandling: 'delete' }, manager).expect(200);

      expect(await Promise.all(ids.map(deleted))).toEqual([false, true]);
      expect(await t.assignmentsOf(ids[0])).toEqual(['administrator:manual']);
    });

    it('leaves one administrator when two providers are deleted at the same moment', async () => {
      const manager = await managerBesidesAdministrators();
      const ids = [
        await t.createUser('first', { providerId: 5, role: 'administrator' }),
        await t.createUser('second', { providerId: 9, role: 'administrator' }),
      ];

      const responses = await Promise.all(
        [5, 9].map((id) =>
          t
            .http()
            .delete(`/auth/sso/providers/${id}`)
            .set('Authorization', manager)
            .query({ userHandling: 'delete' })
            .then((response) => response),
        ),
      );

      expect(responses.map((response) => response.status)).toEqual([200, 200]);
      expect((await Promise.all(ids.map(deleted))).filter((gone) => !gone)).toHaveLength(1);
      expect(await providerIds()).toEqual([]);
    });

    it('keeps someone whose session started after the check, and says so', async () => {
      const busyId = await t.createUser('busy', { providerId: 5 });
      await startSession(busyId);
      jest.spyOn(t.app.get<UserStore>(USER_STORE), 'findUserIdsWithActiveUsage').mockResolvedValueOnce([]);

      const response = await remove({ userHandling: 'delete' }).expect(200);

      expect(response.body).toMatchObject({ keptUsers: 1, keptReasons: { ...nobodyKept, activeSession: 1 } });
      expect(await deleted(busyId)).toBe(false);
    });

    it('deletes nobody when the choice about the roles of a kept user is missing', async () => {
      await t.role('member', []);
      const busyId = await t.createUser('busy', { providerId: 5 });
      await t.assignFromProvider(busyId, 'member');
      await startSession(busyId);
      const goneId = await t.createUser('gone', { providerId: 5 });
      const counted = jest.spyOn(t.app.get(MetricsService, { strict: false }).usersTotal, 'dec');

      const refused = await remove({ userHandling: 'delete' });
      await t.mails();

      expect([refused.status, refused.body.message]).toEqual([409, 'SSO_ROLE_HANDLING_REQUIRED']);
      expect(await deleted(goneId)).toBe(false);
      expect(await t.links()).toEqual([busyId, goneId]);
      expect(await providerIds()).toEqual([5, 9]);
      expect(await t.assignmentsOf(busyId)).toEqual(['member:sso']);
      expect(await t.audited('identity.user_deleted')).toEqual([]);
      expect(t.mail.removed).toEqual([]);
      expect(counted).not.toHaveBeenCalled();

      await remove({ userHandling: 'delete', roleHandling: 'convert' }).expect(200);
      expect(await deleted(goneId)).toBe(true);
      expect(counted).toHaveBeenCalledTimes(1);
      counted.mockRestore();
    });

    it('is refused without users.delete', async () => {
      await t.role('sso-only', ['system.sso.manage']);
      await t.createUser('sso-admin', { role: 'sso-only' });
      const ssoAdmin = await t.bearer('sso-admin');
      const adaId = await t.createUser('ada', { providerId: 5 });

      expect(await impact(ssoAdmin)).toMatchObject({ mayDeleteUsers: false });
      const refused = await remove({ userHandling: 'delete' }, ssoAdmin);

      expect([refused.status, refused.body.message]).toEqual([403, 'MISSING_USER_DELETE']);
      expect(await providerIds()).toEqual([5, 9]);
      expect(await t.links()).toEqual([adaId]);
      await remove({ userHandling: 'keep' }, ssoAdmin).expect(200);
    });
  });

  it.each(['keep', 'delete'])('"%s" refuses the own account while email is not set up', async (userHandling) => {
    await t.link(adminId);
    await t.createUser('ada', { providerId: 5 });
    t.mail.configured = false;

    expect(await impact()).toMatchObject({ ownAccountLinked: true, emailConfigured: false });
    const refused = await remove({ userHandling });

    expect([refused.status, refused.body.message]).toEqual([409, 'SSO_SELF_LOCKOUT']);
    expect(await providerIds()).toEqual([5, 9]);
    expect(await t.links()).toHaveLength(2);
  });

  it('still deletes without email when the own account is not linked', async () => {
    await t.createUser('ada', { providerId: 5 });
    t.mail.configured = false;

    await remove({ userHandling: 'keep' }).expect(200);
    await t.mails();

    expect(t.mail.removed).toEqual([]);
    expect(await t.links()).toEqual([]);
  });

  it.each([
    ['keep', 'convert', ['member:manual']],
    ['keep', 'delete', []],
  ])('with users "%s", handles their roles as "%s"', async (userHandling, roleHandling, left) => {
    await t.role('member', []);
    const adaId = await t.createUser('ada', { providerId: 5 });
    await t.assignFromProvider(adaId, 'member');

    expect((await remove({ userHandling })).body.message).toBe('SSO_ROLE_HANDLING_REQUIRED');
    await remove({ userHandling, roleHandling }).expect(200);

    expect(await t.assignmentsOf(adaId)).toEqual(left);
  });

  it('asks about roles with "delete" only for users who are kept', async () => {
    await t.role('member', []);
    const goneId = await t.createUser('gone', { providerId: 5 });
    await t.assignFromProvider(goneId, 'member');

    expect(await impact()).toMatchObject({ affectedUserCount: 1, afterUserDeletion: { affectedUserCount: 0 } });
    await remove({ userHandling: 'delete' }).expect(200);
    expect(await t.assignmentsOf(goneId)).toEqual([]);
  });

  it.each([
    ['convert', ['member:manual']],
    ['delete', []],
  ])('with "delete", handles the roles of a kept user as "%s"', async (roleHandling, left) => {
    await t.role('member', []);
    const busyId = await t.createUser('busy', { providerId: 5 });
    await t.assignFromProvider(busyId, 'member');
    await startSession(busyId);

    expect((await remove({ userHandling: 'delete' })).body.message).toBe('SSO_ROLE_HANDLING_REQUIRED');
    await remove({ userHandling: 'delete', roleHandling }).expect(200);

    expect(await t.assignmentsOf(busyId)).toEqual(left);
  });
});
