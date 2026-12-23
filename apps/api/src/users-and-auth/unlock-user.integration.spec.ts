import { ClusterModule } from '../cluster/cluster.module';
import { AuditLog, User } from '@attraccess/database-entities';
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
import { UsersAndAuthModule } from './users-and-auth.module';

process.env.AUTH_SESSION_SECRET ??= 'unlock-user-spec-session-secret-0123456789';

jest.setTimeout(60_000);

const PASSWORD = 'correct-horse-battery';

// ATT-1779: an administrator lifts the lock that too many wrong passwords put on an account.
describe('unlocking a user', () => {
  const previousValkeyUrl = process.env.VALKEY_URL;
  let app: NestExpressApplication;
  let database: DataSource;
  let adminId: number;
  let memberId: number;

  const http = () => request(app.getHttpServer());
  const signIn = (username: string, password = PASSWORD) =>
    http().post('/auth/session/local').send({ username, password, tokenLocation: 'body' });
  const bearer = async (username: string) => {
    const response = await signIn(username);
    expect(response.status).toBe(201);
    return `Bearer ${response.body.authToken}`;
  };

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

  it('lets the user sign in again at once from the same address, and audits it', async () => {
    const admin = await bearer('admin');
    const lockout = () => http().get(`/users/${memberId}/lockout`).set('Authorization', admin);
    expect((await lockout()).body).toEqual({ lockedUntil: null });

    for (let i = 0; i < 5; i += 1) expect((await signIn('member', 'wrong-password')).status).toBe(401);
    // The address and login name are blocked first, any other name of the account runs into the account's lock.
    expect((await signIn('member')).status).toBe(429);
    expect((await signIn('member@example.com')).status).toBe(423);
    expect(new Date((await lockout()).body.lockedUntil).getTime()).toBeGreaterThan(Date.now());

    const unlocked = await http().post(`/users/${memberId}/unlock`).set('Authorization', admin);
    expect(unlocked.status).toBe(204);

    expect((await lockout()).body).toEqual({ lockedUntil: null });
    expect((await signIn('member')).status).toBe(201);
    expect(await database.getRepository(AuditLog).findBy({ action: 'identity.user_unlocked' })).toEqual([
      expect.objectContaining({ actorId: adminId, subjectId: memberId }),
    ]);
  });

  it('is refused without users.update and for an unknown user, and never puts the lock into the user itself', async () => {
    const admin = await bearer('admin');
    const member = await bearer('member');
    const unlock = (id: number, token: string) => http().post(`/users/${id}/unlock`).set('Authorization', token);

    expect((await unlock(adminId, member)).status).toBe(403);
    expect((await http().get(`/users/${adminId}/lockout`).set('Authorization', member)).status).toBe(403);
    // The lock also stops somebody at an open session from guessing its password.
    const own = await unlock(adminId, admin);
    expect([own.status, own.body.message]).toEqual([400, 'CannotUnlockOwnAccount']);
    expect((await unlock(999_999, admin)).status).toBe(404);
    const user = await http().get(`/users/${memberId}`).set('Authorization', admin);
    expect(user.body).not.toHaveProperty('lockedUntil');
  });
});
