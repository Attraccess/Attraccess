import { AUDIT_RECORDER } from '../audit/recorder/audit-event';
import { ClassSerializerInterceptor, INestApplication, Injectable, ValidationPipe } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy } from 'passport-custom';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { BillingTransaction, ResourceUsage, User } from '@attraccess/database-entities';
import { EffectivePermissionsGuard } from '@attraccess/plugins-backend-sdk';
import { LicenseGuard } from '../license/license.guard';
import { LicenseService } from '../license/license.service';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';
import { ANALYTICS_READER } from './analytics-reader.port';
import { TypeOrmAnalyticsReader } from '../database/adapters/analytics/typeorm-analytics-reader';
import { ResourceOperatingAttributionService } from '../resources/operating-intervals/resource-operating-attribution.service';
import { UsersAdminController } from '../users-and-auth/users/users-admin.controller';
import { UsersService } from '../users-and-auth/users/users.service';
import { UserAdministrationService } from '../users-and-auth/users/user-administration.service';
import { UserPasswordService } from '../users-and-auth/users/user-password.service';
import { BruteForceProtectionService } from '../users-and-auth/rate-limiting/brute-force.service';
import { AuthAuditLogger } from '../users-and-auth/rate-limiting/auth-audit.logger';

// `User.email` is @Exclude()d globally. The analytics export responses expose it through explicit flat
// fields only; this proves that, and that a regular user endpoint still never serializes it.
let permissions: string[];

/**
 * Signs every request in with the permissions of the current test. A session strategy rather than an overridden
 * DualAuthGuard: LicenseGuard runs the real DualAuthGuard itself before the license check (ATT-1536).
 */
@Injectable()
class TestSessionStrategy extends PassportStrategy(Strategy, 'session') {
  async validate() {
    return { id: 1, jwtTokenId: 'tok', authenticationMethod: 'session', effectivePermissions: new Set(permissions) };
  }
}

describe('email exposure (HTTP integration, with the global ClassSerializerInterceptor)', () => {
  let app: INestApplication;
  let billingLicensed: boolean;

  const makeUser = (id: number, email: string) =>
    Object.assign(new User(), { id, username: `user${id}`, email, externalIdentifier: `EXT-${id}` });

  const usage = Object.assign(new ResourceUsage(), {
    id: 1,
    resourceId: 1,
    user: makeUser(1, 'user@example.com'),
    supervisorUser: makeUser(2, 'mentor@example.com'),
    resource: { id: 1, name: 'Lathe', metadata: { costCenter: '4711' } },
  });
  const transaction = Object.assign(new BillingTransaction(), {
    id: 5,
    user: makeUser(1, 'user@example.com'),
    initiator: makeUser(3, 'initiator@example.com'),
    resourceUsage: { id: 1, resource: { id: 1, name: 'Lathe', metadata: { costCenter: '4711' } } },
    items: [],
  });

  const usersService = { findOne: jest.fn() };

  beforeAll(async () => {
    usersService.findOne.mockResolvedValue(makeUser(1, 'user@example.com'));

    const module = await Test.createTestingModule({
      controllers: [AnalyticsController, UsersAdminController],
      providers: [
        AnalyticsService,
        { provide: AUDIT_RECORDER, useValue: { record: jest.fn() } },
        {
          provide: ANALYTICS_READER,
          useValue: new TypeOrmAnalyticsReader(
            { findAndCount: async () => [[usage], 1] } as never,
            { findAndCount: async () => [[transaction], 1] } as never,
            {} as never,
          ),
        },
        { provide: ResourceOperatingAttributionService, useValue: {} },
        { provide: UsersService, useValue: usersService },
        { provide: UserPasswordService, useValue: {} },
        { provide: UserAdministrationService, useValue: {} },
        { provide: BruteForceProtectionService, useValue: {} },
        { provide: AuthAuditLogger, useValue: { log: jest.fn() } },
        {
          provide: LicenseService,
          useValue: {
            verifyLicense: async () => {
              if (!billingLicensed) throw new Error('not licensed');
            },
          },
        },
        LicenseGuard,
        EffectivePermissionsGuard,
        TestSessionStrategy,
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true, transformOptions: { enableImplicitConversion: true } }),
    );
    app.useGlobalInterceptors(new ClassSerializerInterceptor(app.get(Reflector)));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    permissions = ['resources.reports.export', 'billing.read', 'users.read'];
    billingLicensed = true;
  });

  const range = 'start=2023-01-01T00:00:00.000Z&end=2023-01-31T00:00:00.000Z';

  it('exposes user and supervisor email, external identifier and resource metadata in the usage export', async () => {
    const response = await request(app.getHttpServer()).get(`/analytics/resource-usage-hours?${range}`).expect(200);
    const row = response.body.data[0];

    expect(row.userEmail).toBe('user@example.com');
    expect(row.supervisorEmail).toBe('mentor@example.com');
    expect(row.user.externalIdentifier).toBe('EXT-1');
    expect(row.resource.metadata).toEqual({ costCenter: '4711' });
    // the nested user objects stay email-free
    expect(row.user).not.toHaveProperty('email');
    expect(row.supervisorUser).not.toHaveProperty('email');
  });

  it('exposes user and initiator email and resource metadata in the billing export for an allowed caller', async () => {
    const response = await request(app.getHttpServer()).get(`/analytics/billing-transactions?${range}`).expect(200);
    const row = response.body.data[0];

    expect(row.userEmail).toBe('user@example.com');
    expect(row.initiatorEmail).toBe('initiator@example.com');
    expect(row.user.externalIdentifier).toBe('EXT-1');
    expect(row.resourceUsage.resource.metadata).toEqual({ costCenter: '4711' });
    expect(row.user).not.toHaveProperty('email');
    expect(row.initiator).not.toHaveProperty('email');
  });

  it.each([
    ['resources.update only', ['resources.update']],
    ['billing.manage only', ['billing.manage']],
    ['billing.read only', ['billing.read']],
    ['resources.reports.export only', ['resources.reports.export']],
    ['resources.update and billing.manage', ['resources.update', 'billing.manage']],
  ])('rejects the billing export for a caller with %s', async (_label, held) => {
    permissions = held;

    await request(app.getHttpServer()).get(`/analytics/billing-transactions?${range}`).expect(403);
  });

  it('rejects the billing export without the billing license module', async () => {
    billingLicensed = false;

    await request(app.getHttpServer()).get(`/analytics/billing-transactions?${range}`).expect(403);
  });

  it('checks permissions before the license, so an unlicensed instance does not tell callers about the module', async () => {
    permissions = ['billing.manage'];
    billingLicensed = false;

    const response = await request(app.getHttpServer()).get(`/analytics/billing-transactions?${range}`).expect(403);

    expect(response.body.message).toBe('Insufficient permissions');
  });

  it.each(['resources.update', 'billing.manage', 'billing.read'])(
    'rejects the resource hours summary for a caller with only %s',
    async (permission) => {
      permissions = [permission];

      await request(app.getHttpServer()).get(`/analytics/resource-hours-summary?${range}`).expect(403);
    },
  );

  it('still excludes the email from a regular user endpoint (GET /users/:id)', async () => {
    const response = await request(app.getHttpServer()).get('/users/1').expect(200);

    expect(response.body.username).toBe('user1');
    expect(response.body).not.toHaveProperty('email');
    expect(JSON.stringify(response.body)).not.toContain('user@example.com');
  });
});
