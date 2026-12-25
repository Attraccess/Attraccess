import { SSOProviderType } from '@attraccess/application-models';
import { UNIT_OF_WORK, type TransactionScope, type UnitOfWork } from '../database/unit-of-work';
import { CREDENTIAL_STORE, type CredentialStore } from './auth/credentials/credential-store.port';
import { SessionService } from './auth/session.service';
import { RBAC_STORE, type RbacStore } from './rbac/rbac.port';
import { RbacService } from './rbac/rbac.service';
import { NEW_PASSWORD, startSsoReleaseApp, type SsoReleaseApp } from '../test-utils/sso-account-release.test-fixture';

jest.setTimeout(90_000);

/** A provider that exists, and one that was deleted while its users stayed linked. */
const EXISTING = 5;
const DELETED = 77;

// ATT-200 / ATT-1852: an administrator disconnects one user from single sign-on.
describe('disconnecting a user from single sign-on', () => {
  let t: SsoReleaseApp;
  let adminId: number;
  let token: string;

  const disconnect = (userId: number, query: Record<string, string> = {}, auth = token) =>
    t.http().delete(`/users/${userId}/sso-link`).set('Authorization', auth).query(query);
  const describeLink = async (userId: number) =>
    (await t.http().get(`/users/${userId}/sso-link`).set('Authorization', token).expect(200)).body;
  const sessions = async (userId: number) =>
    (await t.database.query('SELECT count(*)::int AS "count" FROM "session" WHERE "userId" = $1', [userId]))[0].count;
  /** A session the user opened before they were linked, as a sign-in through the provider would leave one. */
  const linkedUserWithSession = async (providerId: number) => {
    const userId = await t.createUser('ada');
    const session = await t.bearer('ada');
    await t.database.query('DELETE FROM "authentication_detail" WHERE "userId" = $1', [userId]);
    await t.link(userId, providerId);
    return { userId, session };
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

  it.each([
    ['an existing provider', EXISTING, 0],
    ['a deleted provider', DELETED, 1],
  ])('with %s: the user sets a password with the emailed link and signs in', async (_name, providerId, left) => {
    const { userId } = await linkedUserWithSession(providerId);
    expect(await describeLink(userId)).toMatchObject({
      linked: true,
      providerDeleted: providerId === DELETED,
      roles: [],
      emailConfigured: true,
    });

    const response = await disconnect(userId).expect(200);
    await t.mails();

    expect(response.body).toEqual({ emailSent: true, administratorKept: false, sessionsLeftOpen: false });
    expect(await t.links()).toEqual([]);
    expect(await sessions(userId)).toBe(left);
    await t
      .http()
      .post(`/users/${userId}/change-password-by-token`)
      .send({ token: t.mail.removed[0].token, password: NEW_PASSWORD })
      .expect(201);
    expect((await t.signIn('ada', NEW_PASSWORD)).status).toBe(201);
    expect(await t.audited('identity.user_sso_disconnected')).toEqual([
      expect.objectContaining({ actorId: adminId, subjectId: userId, details: { providerId } }),
    ]);
    expect(await describeLink(userId)).toMatchObject({ linked: false });
    expect((await disconnect(userId)).body.message).toBe('SSO_NOT_LINKED');
  });

  it('works without an SSO license', async () => {
    const userId = await t.createUser('ada', { providerId: EXISTING });
    t.state.licensed = false;
    // the deletion of a provider does need the license
    await t.http().delete(`/auth/sso/providers/${EXISTING}`).set('Authorization', token).expect(403);

    expect(await describeLink(userId)).toMatchObject({ linked: true, providerDeleted: false });
    await disconnect(userId).expect(200);

    expect(await t.links()).toEqual([]);
  });

  it.each([
    ['convert', ['member:manual']],
    ['delete', []],
  ])('asks what happens to the roles from the provider: "%s"', async (roleHandling, left) => {
    await t.role('member', []);
    const userId = await t.createUser('ada', { providerId: EXISTING });
    await t.assignFromProvider(userId, 'member');
    // someone else of the same provider, who is not touched
    const bobId = await t.createUser('bob', { providerId: EXISTING });
    await t.assignFromProvider(bobId, 'member');
    expect(await describeLink(userId)).toMatchObject({
      roles: [{ key: expect.any(String), name: 'member' }],
      deleteRolesRefusal: null,
    });

    expect((await disconnect(userId)).body.message).toBe('SSO_ROLE_HANDLING_REQUIRED');
    expect(await t.links()).toEqual([userId, bobId]);
    await disconnect(userId, { roleHandling }).expect(200);

    expect(await t.assignmentsOf(userId)).toEqual(left);
    expect(await t.assignmentsOf(bobId)).toEqual(['member:sso']);
    expect(await t.links()).toEqual([bobId]);
    expect((await t.audited('identity.user_sso_disconnected'))[0].details).toEqual({
      providerId: EXISTING,
      roleHandling,
    });
  });

  it('refuses to remove the roles without the right to manage roles', async () => {
    await t.role('editor', ['users.read', 'users.update']);
    await t.createUser('editor', { role: 'editor' });
    const editor = await t.bearer('editor');
    await t.role('member', []);
    const userId = await t.createUser('ada', { providerId: EXISTING });
    await t.assignFromProvider(userId, 'member');

    const refused = await disconnect(userId, { roleHandling: 'delete' }, editor);

    expect([refused.status, refused.body.message]).toEqual([403, 'MISSING_ROLE_MANAGEMENT']);
    expect(await t.links()).toEqual([userId]);
    expect(await t.assignmentsOf(userId)).toEqual(['member:sso']);
    await disconnect(userId, { roleHandling: 'convert' }, editor).expect(200);
  });

  it('leaves the last administrator the role', async () => {
    await t.role('manager', ['system.sso.manage', 'users.read', 'users.update', 'users.delete', 'users.roles.manage']);
    await t.createUser('manager', { role: 'manager' });
    const manager = await t.bearer('manager');
    await t.database.query('DELETE FROM "user_role" WHERE "userId" = $1', [adminId]);
    const userId = await t.createUser('ada', { providerId: EXISTING });
    await t.assignFromProvider(userId, 'administrator');

    const response = await disconnect(userId, { roleHandling: 'delete' }, manager).expect(200);

    expect(response.body).toMatchObject({ administratorKept: true });
    expect(await t.assignmentsOf(userId)).toEqual(['administrator:manual']);
    expect((await t.audited('identity.user_sso_disconnected'))[0].details).toMatchObject({ administratorKept: 'yes' });
  });

  it('does not let a role sync of the old provider give roles back', async () => {
    await t.role('member', []);
    const userId = await t.createUser('ada', { providerId: EXISTING });
    const sync = () =>
      t.app.get(RbacService).syncSsoRoles(userId, [{ roleKey: 'member' }], SSOProviderType.OIDC, EXISTING);
    await sync();
    expect(await t.assignmentsOf(userId)).toEqual(['member:sso']);
    await disconnect(userId, { roleHandling: 'delete' }).expect(200);

    await sync();

    expect(await t.assignmentsOf(userId)).toEqual([]);
  });

  describe('at the same moment as a role sync', () => {
    const syncAda = (userId: number, scope: TransactionScope) =>
      t.app
        .get<RbacStore>(RBAC_STORE)
        .syncSsoAssignments(userId, [{ roleKey: 'member' }], SSOProviderType.OIDC, EXISTING, scope);
    /** Runs `first` in a transaction that stays open until `second` has had time to start and wait for it. */
    const interleave = async <T>(first: (scope: TransactionScope) => Promise<unknown>, second: () => Promise<T>) => {
      let started!: () => void;
      let commit!: () => void;
      const written = new Promise<void>((resolve) => (started = resolve));
      const mayCommit = new Promise<void>((resolve) => (commit = resolve));
      const transaction = t.app.get<UnitOfWork>(UNIT_OF_WORK).run(async (scope) => {
        await first(scope);
        started();
        await mayCommit;
      });
      await written;
      let finished = false;
      const waiting = second().finally(() => (finished = true));
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(finished).toBe(false);
      commit();
      await transaction;
      return waiting;
    };

    it('removes what the sync was writing', async () => {
      await t.role('member', []);
      const userId = await t.createUser('ada', { providerId: EXISTING });

      const response = await interleave(
        (scope) => syncAda(userId, scope),
        () => disconnect(userId, { roleHandling: 'delete' }).then((result) => result),
      );

      expect(response.status).toBe(200);
      expect(await t.assignmentsOf(userId)).toEqual([]);
    });

    it('leaves a sync that had to wait nothing to write', async () => {
      await t.role('member', []);
      const userId = await t.createUser('ada', { providerId: EXISTING });
      const credentials = t.app.get<CredentialStore>(CREDENTIAL_STORE);

      const changes = await interleave(
        async (scope) => {
          await credentials.lockSsoProvider(EXISTING, scope);
          await credentials.lockSsoLink(userId, scope);
          await credentials.removeSsoByUser(userId, scope);
        },
        () => t.app.get<UnitOfWork>(UNIT_OF_WORK).run((scope) => syncAda(userId, scope)),
      );

      expect(changes).toEqual({ added: [], removed: [], updated: [] });
      expect(await t.assignmentsOf(userId)).toEqual([]);
    });
  });

  it('says so when the user is disconnected but could not be signed out', async () => {
    const { userId } = await linkedUserWithSession(EXISTING);
    jest
      .spyOn(t.app.get(SessionService), 'revokeAllUserSessions')
      .mockRejectedValueOnce(new Error('session store unavailable'));

    const response = await disconnect(userId).expect(200);

    expect(response.body).toMatchObject({ sessionsLeftOpen: true });
    expect(await t.links()).toEqual([]);
    expect(await t.audited('identity.user_sso_disconnected')).toHaveLength(1);
  });

  it('sends a disabled user no email', async () => {
    const userId = await t.createUser('ada', { providerId: EXISTING });
    await t.database.query('UPDATE "user" SET "isDisabled" = true WHERE "id" = $1', [userId]);

    const response = await disconnect(userId).expect(200);
    await t.mails();

    expect(response.body).toMatchObject({ emailSent: false });
    expect(t.mail.removed).toEqual([]);
    expect(await t.links()).toEqual([]);
  });

  it('is refused without users.update and for users with more permissions than the actor', async () => {
    const userId = await t.createUser('ada', { providerId: EXISTING });
    await t.role('almost', ['users.read', 'users.delete', 'users.roles.manage', 'system.sso.manage']);
    await t.createUser('almost', { role: 'almost' });
    expect((await disconnect(userId, {}, await t.bearer('almost'))).status).toBe(403);
    expect(await t.links()).toEqual([userId]);
    await t.role('more', ['x.more']);
    await t.assign(userId, 'more');

    const refused = await disconnect(userId);

    expect([refused.status, refused.body.message]).toEqual([403, 'UserPermissionsExceedYourOwn']);
    expect(await t.links()).toEqual([userId]);
  });

  it('disconnects the own account only while email is set up, and keeps the current session', async () => {
    const other = await t.bearer('admin');
    await t.link(adminId, EXISTING);
    t.mail.configured = false;
    const refused = await disconnect(adminId);
    expect([refused.status, refused.body.message]).toEqual([409, 'SSO_SELF_LOCKOUT']);
    expect(await t.links()).toEqual([adminId]);

    t.mail.configured = true;
    await disconnect(adminId).expect(200);

    await t.http().get('/users/me').set('Authorization', token).expect(200);
    await t.http().get('/users/me').set('Authorization', other).expect(401);
  });

  it('disconnects other users without email, and says that none was sent', async () => {
    const userId = await t.createUser('ada', { providerId: EXISTING });
    t.mail.configured = false;

    const response = await disconnect(userId).expect(200);

    expect(response.body).toEqual({ emailSent: false, administratorKept: false, sessionsLeftOpen: false });
    expect(await t.links()).toEqual([]);
  });
});
