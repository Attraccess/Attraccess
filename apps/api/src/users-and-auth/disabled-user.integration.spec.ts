import { ClusterModule } from '../cluster/cluster.module';
import { AuditLog, Session, User } from '@attraccess/database-entities';
import { AuthenticationType } from '@attraccess/application-models';
import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { testTypeOrmModule, dropTestDatabases } from '../test-utils/typeorm-test-module.test-fixture';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AuditModule } from '../audit/audit.module';
import { SecurityModule } from '../common/security/security.module';
import appConfiguration, { AppConfigType } from '../config/app.config';
import sessionConfig from '../config/session.config';
import storageConfigObject from '../config/storage.config';
import valkeyConfig from '../config/valkey.config';
import { configureBootstrapHttp } from '../main.bootstrap';
import { MetricsModule } from '../metrics/metrics.module';
import { ValkeyModule } from '../valkey/valkey.module';
import { AuthService } from './auth/auth.service';
import { RbacService } from './rbac/rbac.service';
import { UserAdministrationService } from './users/user-administration.service';
import { UsersService } from './users/users.service';
import { UsersAndAuthModule } from './users-and-auth.module';

process.env.AUTH_SESSION_SECRET ??= 'disabled-user-spec-session-secret-0123456789';

jest.setTimeout(60_000);

const PASSWORD = 'correct-horse-battery';

// ATT-1549: a disabled user cannot sign in, and the sessions they hold answer 401 on their next request.
describe('a disabled user', () => {
  const previousValkeyUrl = process.env.VALKEY_URL;
  let app: NestExpressApplication;
  let database: DataSource;
  let adminId: number;
  let memberId: number;

  const http = () => request(app.getHttpServer());
  const signIn = (username: string, password = PASSWORD, tokenLocation: 'body' | 'cookie' = 'body') =>
    http().post('/auth/session/local').send({ username, password, tokenLocation });
  const bearer = async (username: string) => {
    const response = await signIn(username);
    expect(response.status).toBe(201);
    return `Bearer ${response.body.authToken}`;
  };
  const setDisabled = (id: number, isDisabled: boolean) =>
    database.query('UPDATE "user" SET "isDisabled" = $1 WHERE id = $2', [isDisabled, id]);
  const permissionKeys = async () =>
    (await database.query('SELECT "key" FROM "permission"')).map((row: { key: string }) => row.key) as string[];
  const sessionsOf = (userId: number) => database.getRepository(Session).countBy({ userId });

  async function createUser(username: string): Promise<number> {
    // Directly in the database: creating users through the service needs a license key.
    const user = await database
      .getRepository(User)
      .save({ username, email: `${username}@example.com`, isEmailVerified: true });
    await app.get(AuthService).addAuthenticationDetails(user.id, {
      type: AuthenticationType.LOCAL_PASSWORD,
      details: { password: PASSWORD },
    });
    return user.id;
  }

  beforeAll(async () => {
    delete process.env.VALKEY_URL;
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    jest.spyOn(Logger.prototype, 'log').mockImplementation();
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          load: [appConfiguration, storageConfigObject, sessionConfig, valkeyConfig],
          isGlobal: true,
        }),
        EventEmitterModule.forRoot(),
        testTypeOrmModule(),
        MetricsModule,
        ValkeyModule,
        AuditModule,
        SecurityModule,
        ClusterModule,
        UsersAndAuthModule,
      ],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    configureBootstrapHttp(app, {} as AppConfigType, new Logger('Bootstrap'));
    // The validation of the real API (configureBootstrapApi), without its global prefix.
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true, transformOptions: { enableImplicitConversion: true } }),
    );
    await app.init();
    database = app.get(DataSource);

    // The test schema is synchronized, not migrated: seed the administrator role with the permissions used here.
    await database.query(
      `INSERT INTO "permission" ("key", "label", "description", "category") VALUES
        ('users.read', 'Read users', 'Read users', 'users'),
        ('users.update', 'Update users', 'Update users', 'users')
       ON CONFLICT ("key") DO NOTHING`,
    );
    await database.query(
      `INSERT INTO "role" ("key", "name", "description", "isSystemManaged") VALUES
        ('administrator', 'Administrator', 'Has all permissions in the system', true)`,
    );
    await database.query(
      `INSERT INTO "role_permission" ("roleId", "permissionKey")
       SELECT "role"."id", "permission"."key" FROM "role", "permission" WHERE "role"."key" = 'administrator'`,
    );
    adminId = await createUser('admin');
    await app.get(RbacService).assignRoleByKey(adminId, 'administrator');
    memberId = await createUser('member');
  });

  afterAll(async () => {
    await app?.close();
    await dropTestDatabases();
    if (previousValkeyUrl !== undefined) process.env.VALKEY_URL = previousValkeyUrl;
    jest.restoreAllMocks();
  });

  afterEach(async () => {
    await setDisabled(memberId, false);
    await setDisabled(adminId, false);
  });

  it('loses a bearer session on its next request, also for refreshing it', async () => {
    const token = await bearer('member');
    expect((await http().get('/users/me').set('Authorization', token)).status).toBe(200);

    await setDisabled(memberId, true);

    const me = await http().get('/users/me').set('Authorization', token);
    expect(me.status).toBe(401);
    expect((await http().post('/auth/session/refresh').set('Authorization', token)).status).toBe(401);
  });

  it('loses a cookie session on its next request', async () => {
    const signedIn = await signIn('member', PASSWORD, 'cookie');
    expect(signedIn.status).toBe(201);
    const cookie = signedIn.headers['set-cookie'] as unknown as string[];

    await setDisabled(memberId, true);

    expect((await http().get('/users/me').set('Cookie', cookie)).status).toBe(401);
  });

  it('cannot sign in with the correct password, and gets the usual answer for a wrong one', async () => {
    await setDisabled(memberId, true);
    const before = await sessionsOf(memberId);

    const refused = await signIn('member');
    expect(refused.status).toBe(403);
    expect(refused.body.message).toBe('UserDisabledException');
    expect(await sessionsOf(memberId)).toBe(before);

    const wrong = await signIn('member', 'wrong-password');
    expect(wrong.status).toBe(401);
    expect(wrong.body.message).toBe('UnkownUserOrPasswordException');
  });

  describe('PATCH /users/:id/disabled', () => {
    it('disables a user, ends their sessions and audits it; enabling lets them sign in again', async () => {
      const admin = await bearer('admin');
      const member = await bearer('member');

      const disabled = await http()
        .patch(`/users/${memberId}/disabled`)
        .set('Authorization', admin)
        .send({ isDisabled: true });
      expect(disabled.status).toBe(200);
      expect(disabled.body).toMatchObject({ id: memberId, isDisabled: true });
      expect(await sessionsOf(memberId)).toBe(0);
      expect((await http().get('/users/me').set('Authorization', member)).status).toBe(401);

      const enabled = await http()
        .patch(`/users/${memberId}/disabled`)
        .set('Authorization', admin)
        .send({ isDisabled: false });
      expect(enabled.status).toBe(200);
      expect(enabled.body.isDisabled).toBe(false);
      expect((await signIn('member')).status).toBe(201);

      const actions = (await database.getRepository(AuditLog).find({ order: { id: 'ASC' } }))
        .map((event) => event.action)
        .filter((action) => action === 'identity.user_disabled' || action === 'identity.user_enabled');
      expect(actions).toEqual(['identity.user_disabled', 'identity.user_enabled']);
    });

    it('refuses without users.update, for yourself, for an unknown user and for an invalid body', async () => {
      const admin = await bearer('admin');
      const member = await bearer('member');
      const patch = (id: number, token: string, isDisabled = true) =>
        http().patch(`/users/${id}/disabled`).set('Authorization', token).send({ isDisabled });

      expect((await patch(adminId, member)).status).toBe(403);
      const self = await patch(adminId, admin);
      expect(self.status).toBe(400);
      expect(self.body.message).toBe('CannotDisableOwnAccount');
      expect((await patch(999_999, admin)).status).toBe(404);
      expect((await patch(memberId, admin, 'false' as never)).status).toBe(400);
      expect((await patch(memberId, admin, 'yes' as never)).status).toBe(400);
    });

    it('never disables, deletes or demotes the last enabled administrator, also when a disabled one exists', async () => {
      const otherAdminId = await createUser('other-admin');
      await app.get(RbacService).assignRoleByKey(otherAdminId, 'administrator');
      await setDisabled(otherAdminId, true);
      const administration = app.get(UserAdministrationService);
      const origin = { actor: { id: otherAdminId, authenticationMethod: null } } as never;
      const [{ id: administratorRoleId }] = await database.query(
        `SELECT "id" FROM "role" WHERE "key" = 'administrator'`,
      );

      await expect(administration.setDisabled(adminId, true, { id: otherAdminId }, origin)).rejects.toThrow(
        'Cannot disable the last administrator',
      );
      await expect(app.get(UsersService).deleteOne(adminId)).rejects.toThrow('Cannot delete the last administrator');
      await expect(
        app.get(RbacService).revokeRole(adminId, administratorRoleId, new Set(await permissionKeys())),
      ).rejects.toThrow('Cannot remove the last administrator from the system');

      // Once the other administrator is enabled, the first one may be disabled.
      await setDisabled(otherAdminId, false);
      await expect(administration.setDisabled(adminId, true, { id: otherAdminId }, origin)).resolves.toMatchObject({
        isDisabled: true,
      });
    });

    it('lets only one of two enabled administrators disable the other when both try at once', async () => {
      const secondAdminId = await createUser('second-admin');
      await app.get(RbacService).assignRoleByKey(secondAdminId, 'administrator');
      // Start from exactly two enabled administrators: the previous case left `other-admin` enabled.
      await database.query(`UPDATE "user" SET "isDisabled" = true WHERE "username" = 'other-admin'`);
      const administration = app.get(UserAdministrationService);
      const disable = (actorId: number, targetId: number) =>
        administration.setDisabled(targetId, true, { id: actorId }, {
          actor: { id: actorId, authenticationMethod: null },
        } as never);

      const results = await Promise.allSettled([disable(adminId, secondAdminId), disable(secondAdminId, adminId)]);

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      const [refused] = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
      expect(refused.reason.message).toBe('Cannot disable the last administrator');
      const enabled = await database.query(
        `SELECT count(*)::int AS "count" FROM "user" WHERE id = ANY($1) AND "isDisabled" = false`,
        [[adminId, secondAdminId]],
      );
      expect(enabled[0].count).toBe(1);
    });
  });
});
