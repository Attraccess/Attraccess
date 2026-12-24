import { NetworkRestrictionService } from '../../../network-restriction/network-restriction.service';
import {
  CanActivate,
  ClassSerializerInterceptor,
  ExecutionContext,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DualAuthGuard, EffectivePermissionsGuard } from '@attraccess/plugins-backend-sdk';
import { ResourceUsageController } from './resource-usage.controller';
import { ResourceUsageService } from './resource-usage.service';
import { ResourceActivityVisibilityService } from '../authorization/resource-activity-visibility.service';
import { SessionEndNotifier } from '../pre-start/session-end-notifier.service';
import { SessionEndMaintenanceRequests } from './session-end-maintenance-requests';
import { PreStartService } from '../pre-start/pre-start.service';
import { ResourceListVisibilityService } from '../../visibility/resource-list-visibility.service';
import { expectOnlyUserSummaries, sessionWithPrivateUsers } from '../dtos/usage-session-response.test-fixture';

/** The caller of the next request; tests set their own. */
let caller: { id: number; permissions: string[] } = { id: 7, permissions: ['resources.update'] };

class FakeAuth implements CanActivate {
  canActivate(context: ExecutionContext) {
    context.switchToHttp().getRequest().user = {
      id: caller.id,
      authenticationMethod: 'session',
      effectivePermissions: new Set(caller.permissions),
    };
    return true;
  }
}

/**
 * Users as the session keeps them (with the mail address flows and notifications need), plus the private columns of a
 * full account record, as if one ever reached a session: none of them may be answered.
 */
const withSecrets = <T extends object>(user: T) => ({
  ...user,
  passwordResetToken: 'reset-token',
  emailVerificationToken: 'verify-token',
  deleteAccountToken: 'delete-token',
  nfcKeySeedToken: 'nfc-seed-token',
});

/** User 2's session, supervised by 3, in a project of 4, with a form submitted by 5 (see the fixture). */
const fixture = sessionWithPrivateUsers({ resourceId: 5 });
const session = {
  ...fixture,
  user: withSecrets(fixture.user as object),
  supervisorUser: withSecrets(fixture.supervisorUser as object),
};

const PRIVATE = ['@example.test', 'reset-token', 'verify-token', 'delete-token', 'nfc-seed-token'];

describe('usage session responses', () => {
  let app: INestApplication;
  const service = {
    resolveStartRequest: jest.fn(async (_resourceId: number, dto: object) => dto),
    startSession: jest.fn().mockResolvedValue(session),
    endSession: jest.fn().mockResolvedValue(session),
    lockDoor: jest.fn().mockResolvedValue(session),
    unlockDoor: jest.fn().mockResolvedValue(session),
    isAccessOnlyDoor: jest.fn().mockResolvedValue(false),
    unlatchDoor: jest.fn().mockResolvedValue(session),
    updateSessionProject: jest.fn().mockResolvedValue(session),
    getResourceUsageHistory: jest.fn().mockResolvedValue({ data: [session], total: 1 }),
    getActiveSessionOverview: jest.fn().mockResolvedValue({
      usage: session,
      usages: [session],
      activeSessionCount: 1,
      maxParallelSessions: 1,
      isFull: true,
    }),
    getSessionDetails: jest.fn().mockResolvedValue(session),
    openDoor: jest.fn().mockResolvedValue(session),
    extendSession: jest.fn().mockResolvedValue(session),
    switchSessionProject: jest.fn().mockResolvedValue(session),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ResourceUsageController],
      providers: [
        { provide: ResourceListVisibilityService, useValue: { canSee: jest.fn(async () => true) } },
        { provide: ResourceUsageService, useValue: service },
        {
          provide: ResourceActivityVisibilityService,
          useValue: Object.assign(new ResourceActivityVisibilityService({} as never, {} as never, {} as never), {
            resolve: jest.fn().mockResolvedValue('full'),
            resolveSessions: jest.fn().mockResolvedValue('full'),
          }),
        },
        { provide: PreStartService, useValue: { gateHttp: jest.fn().mockResolvedValue(undefined) } },
        { provide: SessionEndNotifier, useValue: { applyDefault: jest.fn() } },
        { provide: SessionEndMaintenanceRequests, useValue: { fileAfterEnd: jest.fn() } },
        { provide: NetworkRestrictionService, useValue: { assertAllowed: jest.fn() } },
      ],
    })
      .overrideGuard(DualAuthGuard)
      .useClass(FakeAuth)
      .overrideGuard(EffectivePermissionsGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication();
    // As in main.bootstrap: plain records pass the serializer unchanged, so only the mapping keeps data private.
    app.useGlobalInterceptors(new ClassSerializerInterceptor(app.get(Reflector)));
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  afterAll(() => app.close());

  const ENDPOINTS = [
    ['post', '/resources/5/usage/start', {}],
    ['put', '/resources/5/usage/end', {}],
    ['post', '/resources/5/usage/extend', { extendByMinutes: 60 }],
    ['post', '/resources/5/usage/lock', {}],
    ['post', '/resources/5/usage/unlock', {}],
    ['post', '/resources/5/usage/unlatch', {}],
    ['post', '/resources/5/usage/open', {}],
    ['put', '/resources/5/usage/sessions/8/project', { projectId: null }],
    ['post', '/resources/5/usage/sessions/active/project', { mode: 'whole-session', projectId: null }],
    ['get', '/resources/5/usage/history?page=1&limit=10', undefined],
    ['get', '/resources/5/usage/active', undefined],
    ['get', '/resources/5/usage/8', undefined],
  ] as const;

  const call = async (method: (typeof ENDPOINTS)[number][0], path: string, body?: object) => {
    const pending = request(app.getHttpServer())[method](path);
    const response = body === undefined ? await pending : await pending.send(body);
    expect(response.status).toBeLessThan(300);
    return response.body;
  };

  /** The sessions of a response: the active read has two places, the history a page. */
  const sessionsOf = (path: string, body: { usage?: object; usages?: object[]; data?: object[] }) => {
    if (path.endsWith('/active')) return [body.usage, ...(body.usages ?? [])] as object[];
    if (path.includes('/history')) return body.data as object[];
    return [body];
  };

  beforeEach(() => {
    caller = { id: 7, permissions: [] };
  });

  it.each(ENDPOINTS)('%s %s answers users without their mail address or tokens', async (method, path, body) => {
    const text = JSON.stringify(await call(method, path, body));
    for (const value of PRIVATE) expect(text).not.toContain(value);
    for (const key of ['email', 'passwordResetToken', 'emailVerificationToken', 'nfcKeySeedToken']) {
      expect(text).not.toContain(`"${key}"`);
    }
    expect(text).toContain('"username":"user-2"');
  });

  // ATT-1449 (QA: GET active as an ordinary user with full activity access showed another user's balance).
  it.each(ENDPOINTS)(
    "%s %s answers every embedded user as the summary, and another user's billing factor not at all",
    async (method, path, body) => {
      const response = await call(method, path, body);
      for (const usage of sessionsOf(path, response)) {
        expect(expectOnlyUserSummaries(usage)).toEqual([
          '$.user',
          '$.supervisorUser',
          '$.project.owner',
          '$.formSubmissions[0].user',
        ]);
        expect(usage).not.toHaveProperty('billingFactor');
        expect(usage).not.toHaveProperty('billingTransaction');
        expect(usage).toMatchObject({ sessionDurationCreditsPerMinute: 5, creditsPerUsage: 10 });
      }
    },
  );

  describe('the session billing factor', () => {
    const activeBillingFactor = async () => {
      const response = await call('get', '/resources/5/usage/active');
      return [response.usage, ...response.usages].map((usage: object) =>
        'billingFactor' in usage ? usage.billingFactor : 'absent',
      );
    };

    it.each([
      ['the session user', 2, []],
      ['a billing reader', 7, ['billing.read']],
      ['a billing manager', 7, ['billing.manage']],
      ['a resource manager', 7, ['resources.update']],
      ['an access manager', 7, ['resources.access.manage']],
    ])('reaches %s', async (_name, id, permissions) => {
      caller = { id, permissions };
      expect(await activeBillingFactor()).toEqual([80, 80]);
      expect((await call('get', '/resources/5/usage/8')).billingFactor).toBe(80);
      expect((await call('get', '/resources/5/usage/history?page=1&limit=10')).data[0].billingFactor).toBe(80);
    });

    it.each(ENDPOINTS)('%s %s answers the session user with their billing factor', async (method, path, body) => {
      caller = { id: 2, permissions: [] };
      for (const usage of sessionsOf(path, await call(method, path, body))) {
        expect(usage).toHaveProperty('billingFactor', 80);
      }
    });

    it.each([
      ['an ordinary viewer with full access', []],
      ['a user reader', ['users.read']],
    ])('does not reach %s', async (_name, permissions) => {
      caller = { id: 7, permissions };
      expect(await activeBillingFactor()).toEqual(['absent', 'absent']);
      expect(await call('get', '/resources/5/usage/8')).not.toHaveProperty('billingFactor');
      expect((await call('get', '/resources/5/usage/history?page=1&limit=10')).data[0]).not.toHaveProperty(
        'billingFactor',
      );
    });
  });
});
