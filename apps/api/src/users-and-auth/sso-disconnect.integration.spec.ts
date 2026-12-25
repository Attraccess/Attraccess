import { SSOProviderType } from '@attraccess/application-models';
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

    expect(response.body).toEqual({ emailSent: true, administratorKept: false });
    expect(await t.links()).toEqual([]);
    expect(await sessions(userId)).toBe(left);
    await t
      .http()
      .post(`/users/${userId}/change-password-by-token`)
      .send({ token: t.mail.removed[0].token, password: NEW_PASSWORD })
      .expect(201);
    expect((await t.signIn('ada', NEW_PASSWORD)).status).toBe(201);
    expect(await t.audited('identity.user_sso_disconnected')).toEqual([
      expect.objectContaining({ actorId: adminId, subjectId: userId }),
    ]);
    expect(await describeLink(userId)).toMatchObject({ linked: false });
    expect((await disconnect(userId)).body.message).toBe('SSO_NOT_LINKED');
  });

  it('works without an SSO license', async () => {
    const userId = await t.createUser('ada', { providerId: EXISTING });
    t.state.licensed = false;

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
    expect(await describeLink(userId)).toMatchObject({
      roles: [{ key: expect.any(String), name: 'member' }],
      deleteRolesRefusal: null,
    });

    expect((await disconnect(userId)).body.message).toBe('SSO_ROLE_HANDLING_REQUIRED');
    expect(await t.links()).toEqual([userId]);
    await disconnect(userId, { roleHandling }).expect(200);

    expect(await t.assignmentsOf(userId)).toEqual(left);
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

  it('is refused without users.update and for users with more permissions than the actor', async () => {
    const userId = await t.createUser('ada', { providerId: EXISTING });
    await t.createUser('member');
    expect((await disconnect(userId, {}, await t.bearer('member'))).status).toBe(403);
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

    expect(response.body).toEqual({ emailSent: false, administratorKept: false });
    expect(await t.links()).toEqual([]);
  });
});
