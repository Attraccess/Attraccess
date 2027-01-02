import { AuditLog, AuthenticationDetail, SSOProviderOIDCConfiguration, User } from '@attraccess/database-entities';
import { AuthenticationType, SSOProviderType } from '@attraccess/application-models';
import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AuditModule } from '../audit/audit.module';
import { ClusterModule } from '../cluster/cluster.module';
import { SecurityModule } from '../common/security/security.module';
import appConfiguration from '../config/app.config';
import storageConfigObject from '../config/storage.config';
import valkeyConfig from '../config/valkey.config';
import { EmailService } from '../email/email.service';
import { LicenseError, LicenseService } from '../license/license.service';
import { configureBootstrapHttp } from '../main.bootstrap';
import { MetricsModule } from '../metrics/metrics.module';
import { dropTestDatabases, testTypeOrmModule } from './typeorm-test-module.test-fixture';
import { ValkeyModule } from '../valkey/valkey.module';
import { AuthService } from '../users-and-auth/auth/auth.service';
import { RbacService } from '../users-and-auth/rbac/rbac.service';
import { UserPasswordService } from '../users-and-auth/users/user-password.service';
import { UsersAndAuthModule } from '../users-and-auth/users-and-auth.module';

export const PASSWORD = 'correct-horse-battery';
export const NEW_PASSWORD = 'a-new-password-for-me-42';

const PERMISSIONS = ['system.sso.manage', 'users.read', 'users.update', 'users.delete', 'users.roles.manage', 'x.more'];

export interface SentMail {
  to: string;
  token?: string;
}

/**
 * The real users and auth module on PostgreSQL, for what happens to accounts when their single sign-on goes away. Only
 * the mail server and the license are stand-ins.
 */
export async function startSsoReleaseApp() {
  const previousValkeyUrl = process.env.VALKEY_URL;
  delete process.env.VALKEY_URL;
  jest.spyOn(Logger.prototype, 'warn').mockImplementation();
  jest.spyOn(Logger.prototype, 'log').mockImplementation();

  const mail = {
    configured: true,
    removed: [] as SentMail[],
    reset: [] as SentMail[],
    /** Addresses the mail server refuses. */
    refused: [] as string[],
    /** While set, the mail server does not answer until it resolves. */
    held: null as Promise<void> | null,
  };
  const state = { licensed: true };
  const emailService = {
    assertSmtpConfigured: async () => {
      if (!mail.configured) throw new Error('SMTP configuration not set');
    },
    sendSsoAccessRemovedEmail: async (user: User, token: string) => {
      await mail.held;
      if (mail.refused.includes(user.email)) throw new Error('550 mailbox unavailable');
      mail.removed.push({ to: user.email, token });
    },
    sendPasswordResetEmail: async (user: User, token: string) => void mail.reset.push({ to: user.email, token }),
    sendPasswordChangedEmail: async () => undefined,
  };

  const moduleRef = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({ load: [appConfiguration, storageConfigObject, valkeyConfig], isGlobal: true }),
      EventEmitterModule.forRoot(),
      testTypeOrmModule(),
      MetricsModule,
      ValkeyModule,
      AuditModule,
      SecurityModule,
      ClusterModule,
      UsersAndAuthModule,
    ],
  })
    .overrideProvider(EmailService)
    .useValue(emailService)
    .compile();
  // without the error log: a refused email is part of the tests
  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: ['fatal'] });
  configureBootstrapHttp(app);
  // The validation of the real API (configureBootstrapApi), without its global prefix.
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, transform: true, transformOptions: { enableImplicitConversion: true } }),
  );
  await app.init();
  jest.spyOn(app.get(LicenseService, { strict: false }), 'verifyLicense').mockImplementation(async () => {
    if (!state.licensed) throw new LicenseError('no license');
    return undefined as never;
  });
  const database = app.get(DataSource);
  // The test schema is synchronized, not migrated: the single-use marks of link tokens have no entity.
  await database.query(
    'CREATE TABLE "sso_logout_state" ("key" text PRIMARY KEY, "value" text NOT NULL, "expiresAt" bigint NOT NULL)',
  );
  const http = () => request(app.getHttpServer());

  const signIn = (username: string, password = PASSWORD) =>
    http().post('/auth/session/local').send({ username, password, tokenLocation: 'body' });
  const bearer = async (username: string, password = PASSWORD) => {
    const response = await signIn(username, password);
    expect(response.status).toBe(201);
    return `Bearer ${response.body.authToken}`;
  };

  const role = async (key: string, permissions: string[]): Promise<number> => {
    const [{ id }] = await database.query(
      `INSERT INTO "role" ("key", "name", "description", "isSystemManaged") VALUES ($1, $1, '', $2) RETURNING "id"`,
      [key, key === 'administrator'],
    );
    for (const permission of permissions) {
      await database.query(`INSERT INTO "role_permission" ("roleId", "permissionKey") VALUES ($1, $2)`, [
        id,
        permission,
      ]);
    }
    return id;
  };

  /** Empties the accounts and creates the roles again. */
  const reset = async () => {
    await app.get(UserPasswordService).mailRequests.settled();
    for (const table of ['resource_usage', 'resource', 'session', 'audit_log', 'authentication_detail', 'user_role']) {
      await database.query(`DELETE FROM "${table}"`);
    }
    for (const table of ['user', 'role_permission', 'role', 'sso_provider_oidc_configuration', 'sso_provider']) {
      await database.query(`DELETE FROM "${table}"`);
    }
    for (const key of PERMISSIONS) {
      await database.query(
        `INSERT INTO "permission" ("key", "label", "description", "category") VALUES ($1,$1,$1,'x')
         ON CONFLICT ("key") DO NOTHING`,
        [key],
      );
    }
    await database.query(
      `INSERT INTO "sso_provider" ("id", "name", "type") VALUES (5,'Five','OIDC'),(9,'Nine','OIDC')`,
    );
    // a provider needs its configuration to be recorded in the audit log
    for (const ssoProviderId of [5, 9]) {
      await database.getRepository(SSOProviderOIDCConfiguration).save({
        ssoProviderId,
        issuer: 'https://issuer.example',
        authorizationURL: 'https://issuer.example/authorize',
        tokenURL: 'https://issuer.example/token',
        userInfoURL: 'https://issuer.example/userinfo',
        clientId: 'attraccess',
        clientSecret: 'secret',
      });
    }
    await role(
      'administrator',
      PERMISSIONS.filter((key) => key !== 'x.more'),
    );
    mail.configured = true;
    mail.removed.length = 0;
    mail.reset.length = 0;
    mail.refused.length = 0;
    mail.held = null;
    state.licensed = true;
    await app.get(RbacService).invalidateAllPermissions();
  };

  const roleId = async (key: string): Promise<number> =>
    (await database.query(`SELECT "id" FROM "role" WHERE "key" = $1`, [key]))[0].id;

  const assign = async (userId: number, key: string) => {
    await app.get(RbacService).assignRoleByKey(userId, key);
  };

  /** A role assignment as a sign-in through the provider leaves it. */
  const assignFromProvider = async (userId: number, key: string, providerId = 5) =>
    database.query(
      `INSERT INTO "user_role" ("userId", "roleId", "source", "ssoProviderType", "ssoProviderId", "externalValue")
       VALUES ($1, $2, 'sso', 'oidc', $3, 'group')`,
      [userId, await roleId(key), providerId],
    );

  const link = (userId: number, providerId = 5) =>
    database.getRepository(AuthenticationDetail).save({
      userId,
      type: AuthenticationType.SSO,
      providerType: SSOProviderType.OIDC,
      providerId,
      ssoSubject: `subject-${userId}`,
    });

  /** A user with a password, or with `providerId` one who only signs in through that provider. */
  const createUser = async (
    username: string,
    options: { providerId?: number; role?: string; isEmailVerified?: boolean } = {},
  ) => {
    // Directly in the database: creating users through the service needs a license key.
    const user = await database
      .getRepository(User)
      .save({ username, email: `${username}@example.com`, isEmailVerified: options.isEmailVerified ?? true });
    if (options.providerId === undefined) {
      await app.get(AuthService).addAuthenticationDetails(user.id, {
        type: AuthenticationType.LOCAL_PASSWORD,
        details: { password: PASSWORD },
      });
    } else {
      await link(user.id, options.providerId);
    }
    if (options.role) await assign(user.id, options.role);
    return user.id;
  };

  const links = async (): Promise<number[]> =>
    (await database.getRepository(AuthenticationDetail).findBy({ type: AuthenticationType.SSO }))
      .map((detail) => detail.userId)
      .sort((a, b) => a - b);
  const assignmentsOf = async (userId: number): Promise<string[]> =>
    (
      await database.query(
        `SELECT "role"."key" AS "key", "user_role"."source" AS "source" FROM "user_role"
         JOIN "role" ON "role"."id" = "user_role"."roleId" WHERE "userId" = $1 ORDER BY 1, 2`,
        [userId],
      )
    ).map((row: { key: string; source: string }) => `${row.key}:${row.source}`);
  const audited = (action: string) => database.getRepository(AuditLog).findBy({ action });
  const mails = () => app.get(UserPasswordService).mailRequests.settled();

  const close = async () => {
    await mails();
    await app.close();
    await dropTestDatabases();
    if (previousValkeyUrl !== undefined) process.env.VALKEY_URL = previousValkeyUrl;
    jest.restoreAllMocks();
  };

  return {
    app,
    database,
    mail,
    state,
    http,
    signIn,
    bearer,
    role,
    reset,
    assign,
    assignFromProvider,
    link,
    createUser,
    links,
    assignmentsOf,
    audited,
    mails,
    close,
  };
}

export type SsoReleaseApp = Awaited<ReturnType<typeof startSsoReleaseApp>>;
