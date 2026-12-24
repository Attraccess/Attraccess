import { NetworkRestrictionService } from '../../../network-restriction/network-restriction.service';
import { NetworkRestrictedException } from '../../../network-restriction/network-restricted.exception';
import {
  EndedDespiteDevice,
  NetworkRestrictedAction,
  ReleaseOutcome,
  type ReleaseDecision,
} from '@attraccess/application-models';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ReleaseDecisionService } from '../../release-decisions/release-decision.service';
import type { ReleaseDecisionStore } from '../../release-decisions/release-decision-store.port';
import { ResourceReleaseDecisionEvent } from '../../release-decisions/release-decision.event';
import { ForbiddenException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { ResourceUsageController } from './resource-usage.controller';
import { ResourceUsageService } from './resource-usage.service';
import { ResourceActivityVisibilityService } from '../authorization/resource-activity-visibility.service';
import { PreStartService } from '../pre-start/pre-start.service';
import { MaintenanceRequestService } from '../../maintenances/maintenance-request.service';
import { LicenseService } from '../../../license/license.service';
import { SessionEndNotifier } from '../pre-start/session-end-notifier.service';
import { SessionEndMaintenanceRequests } from './session-end-maintenance-requests';
import { ResourceListVisibilityService } from '../../visibility/resource-list-visibility.service';

// Both are required: a wiring mistake must fail module compilation, not silently skip the gate.
const gateProviders = [
  { provide: PreStartService, useValue: { gateHttp: jest.fn() } },
  { provide: SessionEndNotifier, useValue: { applyDefault: jest.fn() } },
  { provide: SessionEndMaintenanceRequests, useValue: { fileAfterEnd: jest.fn() } },
  { provide: NetworkRestrictionService, useValue: { assertAllowed: jest.fn() } },
];

it('passes the authenticated user and both IDs to the usage details lookup', async () => {
  const getSessionDetails = jest.fn().mockResolvedValue({ id: 8 });
  const moduleRef = await Test.createTestingModule({
    controllers: [ResourceUsageController],
    providers: [
      {
        provide: ResourceListVisibilityService,
        useValue: { canSee: jest.fn(async () => true), permittedForUserId: jest.fn(async () => undefined) },
      },
      ...gateProviders,
      { provide: ResourceUsageService, useValue: { getSessionDetails } },
      {
        provide: ResourceActivityVisibilityService,
        useValue: Object.assign(new ResourceActivityVisibilityService({} as never, {} as never, {} as never), {
          resolveSessions: jest.fn().mockResolvedValue('full'),
        }),
      },
    ],
  }).compile();
  const request = { user: { id: 1, effectivePermissions: new Set(['resources.update']) } } as AuthenticatedRequest;
  expect(await moduleRef.get(ResourceUsageController).getSession(5, 8, request)).toEqual({ id: 8 });
  expect(getSessionDetails).toHaveBeenCalledWith(5, 8, request.user, true, undefined);
});

describe('usage history visibility', () => {
  const sessions = [
    { id: 1, resourceId: 5, userId: 1, startNotes: 'mine' },
    {
      id: 2,
      resourceId: 5,
      userId: 2,
      startNotes: 'theirs',
      user: { id: 2, username: 'other', firstName: null, lastName: null, isDeleted: false },
    },
  ];
  const build = async (access: 'full' | 'anonymous' | 'none') => {
    const getResourceUsageHistory = jest.fn().mockResolvedValue({ data: sessions, total: 2 });
    const moduleRef = await Test.createTestingModule({
      controllers: [ResourceUsageController],
      providers: [
        {
          provide: ResourceListVisibilityService,
          useValue: { canSee: jest.fn(async () => true), permittedForUserId: jest.fn(async () => undefined) },
        },
        ...gateProviders,
        { provide: ResourceUsageService, useValue: { getResourceUsageHistory } },
        {
          provide: ResourceActivityVisibilityService,
          useValue: new ResourceActivityVisibilityService({} as never, {} as never, {} as never),
        },
      ],
    }).compile();
    moduleRef.get(ResourceActivityVisibilityService).resolveSessions = jest.fn().mockResolvedValue(access);
    return { controller: moduleRef.get(ResourceUsageController), getResourceUsageHistory };
  };
  const request = {
    user: { id: 1, effectivePermissions: new Set(['resources.access.manage']) },
  } as AuthenticatedRequest;

  it('gives full access every session, optionally filtered by user', async () => {
    const { controller, getResourceUsageHistory } = await build('full');
    const result = await controller.getHistory(5, { page: 1, limit: 10, userId: 2 }, request);
    expect(result.data).toEqual(sessions);
    expect(getResourceUsageHistory).toHaveBeenCalledWith(
      5,
      1,
      10,
      2,
      { sortBy: undefined, sortDirection: undefined },
      undefined,
    );
  });

  it('passes startedAfter on, under the same visibility rule', async () => {
    const { controller, getResourceUsageHistory } = await build('none');
    const startedAfter = new Date('2026-12-01T00:00:00.000Z');
    await controller.getHistory(5, { page: 1, limit: 1, startedAfter }, request);
    expect(getResourceUsageHistory).toHaveBeenCalledWith(5, 1, 1, 1, expect.anything(), startedAfter);
  });

  it("redacts other people's sessions for anonymous access and refuses a user filter", async () => {
    const { controller } = await build('anonymous');
    const result = await controller.getHistory(5, { page: 1, limit: 10 }, request);
    expect(result.data[0]).toEqual(sessions[0]);
    expect(result.data[1]).not.toHaveProperty('user');
    expect(result.data[1]).not.toHaveProperty('startNotes');
    await expect(controller.getHistory(5, { page: 1, limit: 10, userId: 2 }, request)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it("limits hidden activity to the viewer's own sessions", async () => {
    const { controller, getResourceUsageHistory } = await build('none');
    await controller.getHistory(5, { page: 1, limit: 10 }, request);
    expect(getResourceUsageHistory).toHaveBeenCalledWith(
      5,
      1,
      10,
      1,
      { sortBy: undefined, sortDirection: undefined },
      undefined,
    );
    await expect(controller.getHistory(5, { page: 1, limit: 10, userId: 2 }, request)).rejects.toThrow(
      ForbiddenException,
    );
  });
});

describe('active sessions of a machine with parallel sessions', () => {
  const mine = { id: 1, resourceId: 5, userId: 1, user: { username: 'me' } };
  const theirs = { id: 2, resourceId: 5, userId: 2, user: { username: 'other' } };
  const build = async (access: 'full' | 'anonymous' | 'none', usages = [mine, theirs]) => {
    const overview = {
      usage: usages.find((usage) => usage.userId === 1) ?? usages[usages.length - 1] ?? null,
      usages,
      activeSessionCount: usages.length,
      maxParallelSessions: 3,
      isFull: false,
    };
    const moduleRef = await Test.createTestingModule({
      controllers: [ResourceUsageController],
      providers: [
        {
          provide: ResourceListVisibilityService,
          useValue: { canSee: jest.fn(async () => true), permittedForUserId: jest.fn(async () => undefined) },
        },
        ...gateProviders,
        {
          provide: ResourceUsageService,
          useValue: { getActiveSessionOverview: jest.fn().mockResolvedValue(overview) },
        },
        {
          provide: ResourceActivityVisibilityService,
          useValue: Object.assign(new ResourceActivityVisibilityService({} as never, {} as never, {} as never), {
            resolve: jest.fn().mockResolvedValue(access),
          }),
        },
      ],
    }).compile();
    return moduleRef.get(ResourceUsageController);
  };
  const request = { user: { id: 1 } } as AuthenticatedRequest;

  it('returns all sessions with count and limit, and the caller own session as usage', async () => {
    const result = await (await build('full')).getActiveSession(5, request);
    expect(result).toMatchObject({ usage: { id: 1 }, activeSessionCount: 2, maxParallelSessions: 3, isFull: false });
    expect(result.usages.map((usage) => usage.id)).toEqual([1, 2]);
  });

  it('redacts other people sessions for anonymous viewers but keeps the own one', async () => {
    const result = await (await build('anonymous')).getActiveSession(5, request);
    expect(result.usages[0]).toMatchObject({ id: 1, user: { username: 'me' } });
    expect(result.usages[1]).not.toHaveProperty('user');
  });

  it('shows a viewer without activity access only their own session and refuses otherwise', async () => {
    const own = await (await build('none')).getActiveSession(5, request);
    expect(own.usages.map((usage) => usage.id)).toEqual([1]);
    await expect((await build('none', [theirs])).getActiveSession(5, request)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});

it("runs the session-end default for the ended session's owner when a manager ends it", async () => {
  const applyDefault = jest.fn();
  const endSession = jest.fn().mockResolvedValue({ id: 9, userId: 2 });
  const moduleRef = await Test.createTestingModule({
    controllers: [ResourceUsageController],
    providers: [
      {
        provide: ResourceListVisibilityService,
        useValue: { canSee: jest.fn(async () => true), permittedForUserId: jest.fn(async () => undefined) },
      },
      { provide: PreStartService, useValue: { gateHttp: jest.fn() } },
      { provide: SessionEndNotifier, useValue: { applyDefault } },
      { provide: SessionEndMaintenanceRequests, useValue: { fileAfterEnd: jest.fn() } },
      { provide: NetworkRestrictionService, useValue: { assertAllowed: jest.fn() } },
      { provide: ResourceUsageService, useValue: { endSession } },
      { provide: ResourceActivityVisibilityService, useValue: {} },
    ],
  }).compile();
  const request = { user: { id: 1, locale: 'en', authenticationMethod: 'session' } } as unknown as AuthenticatedRequest;
  await moduleRef.get(ResourceUsageController).endSession(5, {} as never, request);
  expect(applyDefault).toHaveBeenCalledWith({ resourceId: 5, userId: 2, sessionId: 9 }, 'web', 'en');
});

describe('ending a session with a maintenance request', () => {
  const request = { user: { id: 1, locale: 'en', authenticationMethod: 'session' } } as unknown as AuthenticatedRequest;
  const body = { maintenanceRequest: { reason: 'Blade is dull' } };
  const build = async (endSession: jest.Mock, createRequest: jest.Mock) => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ResourceUsageController],
      providers: [
        {
          provide: ResourceListVisibilityService,
          useValue: { canSee: jest.fn(async () => true), permittedForUserId: jest.fn(async () => undefined) },
        },
        { provide: PreStartService, useValue: {} },
        { provide: SessionEndNotifier, useValue: { applyDefault: jest.fn() } },
        // The real filer, so the order against the end is what runs in production.
        SessionEndMaintenanceRequests,
        { provide: MaintenanceRequestService, useValue: { createRequest } },
        { provide: LicenseService, useValue: { verifyLicense: jest.fn().mockResolvedValue({}) } },
        { provide: NetworkRestrictionService, useValue: { assertAllowed: jest.fn() } },
        { provide: ResourceUsageService, useValue: { endSession } },
        { provide: ResourceActivityVisibilityService, useValue: {} },
      ],
    }).compile();
    return moduleRef.get(ResourceUsageController);
  };

  it('files it only after the session ended, for the user who ended it, and says so', async () => {
    const order: string[] = [];
    const endSession = jest.fn(async () => {
      order.push('ended');
      return { id: 9, userId: 2 };
    });
    const createRequest = jest.fn(async () => order.push('filed'));

    const response = await (await build(endSession, createRequest)).endSession(5, body, request);

    expect(order).toEqual(['ended', 'filed']);
    expect(createRequest).toHaveBeenCalledTimes(1);
    expect(createRequest).toHaveBeenCalledWith(5, 1, 'Blade is dull');
    expect(response).toMatchObject({ id: 9, maintenanceRequestFiled: true });
  });

  it('files nothing when the end fails', async () => {
    const createRequest = jest.fn();
    const controller = await build(jest.fn().mockRejectedValue(new Error('busy')), createRequest);

    await expect(controller.endSession(5, body, request)).rejects.toThrow('busy');
    expect(createRequest).not.toHaveBeenCalled();
  });

  it('still ends the session when filing fails, and says the request was not filed', async () => {
    const controller = await build(
      jest.fn().mockResolvedValue({ id: 9, userId: 1 }),
      jest.fn().mockRejectedValue(new Error('database gone')),
    );

    await expect(controller.endSession(5, body, request)).resolves.toMatchObject({
      id: 9,
      maintenanceRequestFiled: false,
    });
  });

  it('says what became of a session that ended although its device failed', async () => {
    const ended = { id: 9, userId: 1, endedDespite: EndedDespiteDevice.MAINTENANCE_REQUESTED };
    const controller = await build(jest.fn().mockResolvedValue(ended), jest.fn());

    expect(await controller.endSession(5, {}, request)).toMatchObject({ id: 9, endedDespite: 'maintenance-requested' });
  });

  it('answers a plain end without the field', async () => {
    const createRequest = jest.fn();
    const controller = await build(jest.fn().mockResolvedValue({ id: 9, userId: 1 }), createRequest);

    const response = await controller.endSession(5, {}, request);
    expect(response).not.toHaveProperty('maintenanceRequestFiled');
    expect(response).not.toHaveProperty('endedDespite');
    expect(createRequest).not.toHaveBeenCalled();
  });
});

describe('start-blocked query', () => {
  const request = { user: { id: 7 } } as AuthenticatedRequest;
  const build = async (queryStartBlocked: jest.Mock) => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ResourceUsageController],
      providers: [
        {
          provide: ResourceListVisibilityService,
          useValue: { canSee: jest.fn(async () => true), permittedForUserId: jest.fn(async () => undefined) },
        },
        { provide: PreStartService, useValue: { gateHttp: jest.fn(), queryStartBlocked } },
        { provide: SessionEndNotifier, useValue: { applyDefault: jest.fn() } },
        { provide: SessionEndMaintenanceRequests, useValue: { fileAfterEnd: jest.fn() } },
        { provide: NetworkRestrictionService, useValue: { assertAllowed: jest.fn() } },
        { provide: ResourceUsageService, useValue: {} },
        { provide: ResourceActivityVisibilityService, useValue: {} },
      ],
    }).compile();
    return moduleRef.get(ResourceUsageController);
  };

  it('answers "not blocked" when no plugin reports a block', async () => {
    const queryStartBlocked = jest.fn().mockResolvedValue(null);
    expect(await (await build(queryStartBlocked)).startBlocked(5, request)).toEqual({ blocked: false });
    expect(queryStartBlocked).toHaveBeenCalledWith(5, request.user);
  });

  it('returns the reason, the end time and the reporting plugin', async () => {
    const reason = { code: 'RESERVED', title: 'Reserved', body: 'Reserved until 16:00.' };
    const controller = await build(
      jest.fn().mockResolvedValue({ plugin: 'reservations', reason, until: '2026-06-01T14:00:00.000Z' }),
    );
    expect(await controller.startBlocked(5, request)).toEqual({
      blocked: true,
      reason,
      until: '2026-06-01T14:00:00.000Z',
      plugin: 'reservations',
    });
  });

  it('leaves out the end time when the plugin gives none', async () => {
    const reason = { code: 'RESERVED', title: 'Reserved', body: 'Not now' };
    const controller = await build(jest.fn().mockResolvedValue({ plugin: 'p', reason }));
    expect(await controller.startBlocked(5, request)).toEqual({ blocked: true, reason, plugin: 'p' });
  });
});

it('documents the statuses a refused or failed project change really answers with', () => {
  const responses = Reflect.getMetadata(
    'swagger/apiResponse',
    ResourceUsageController.prototype.switchSessionProject,
  ) as Record<string, { description: string }>;

  expect(Object.keys(responses).sort()).toEqual(['201', '400', '401', '403', '404', '409', '422', '503']);
  // A failing flow is not a bad request: it answers like at a start or stop.
  expect(responses['400'].description).not.toContain('flow');
  expect(responses['422'].description).toContain('FLOW_EXECUTION_ERROR');
  expect(responses['503'].description).toContain('External effect failed');
  expect(responses['503'].description).toContain('MachineBusyError');
  expect(responses['409'].description).toContain('The project of this session was changed meanwhile');
});

describe('a release the network restriction refuses', () => {
  const build = async (decided: ReleaseDecision[], services: Record<string, jest.Mock>) => {
    const events = new EventEmitter2();
    events.on(ResourceReleaseDecisionEvent.EVENT_NAME, (event: ResourceReleaseDecisionEvent) =>
      decided.push(event.decision),
    );
    const store = { increment: async () => true } as unknown as ReleaseDecisionStore;
    const moduleRef = await Test.createTestingModule({
      controllers: [ResourceUsageController],
      providers: [
        {
          provide: ResourceListVisibilityService,
          useValue: { canSee: jest.fn(async () => true), permittedForUserId: jest.fn(async () => undefined) },
        },
        { provide: PreStartService, useValue: { gateHttp: services.gateHttp } },
        { provide: SessionEndNotifier, useValue: { applyDefault: jest.fn() } },
        { provide: SessionEndMaintenanceRequests, useValue: { fileAfterEnd: jest.fn() } },
        {
          provide: NetworkRestrictionService,
          useValue: {
            assertAllowed: jest.fn(async (_req: unknown, action: NetworkRestrictedAction) => {
              throw new NetworkRestrictedException(action);
            }),
          },
        },
        { provide: ResourceUsageService, useValue: services },
        { provide: ResourceActivityVisibilityService, useValue: {} },
        { provide: ReleaseDecisionService, useValue: new ReleaseDecisionService(store, events) },
      ],
    }).compile();
    return moduleRef.get(ResourceUsageController);
  };
  const requestBy = (authenticationMethod: string) =>
    ({ user: { id: 7, locale: 'en', authenticationMethod } }) as unknown as AuthenticatedRequest;

  it.each([
    ['session', 'web'],
    ['api-token', 'api'],
    ['mcp-oauth', 'api'],
  ])(
    'counts a refused start by %s as one not_permitted %s decision, before any side effect',
    async (method, origin) => {
      const decided: ReleaseDecision[] = [];
      const services = {
        gateHttp: jest.fn(),
        startSession: jest.fn(),
        resolveStartRequest: jest.fn(async (_resourceId: number, dto: object) => dto) as jest.Mock,
      };
      const controller = await build(decided, services);

      await expect(controller.startSession(5, {} as never, requestBy(method))).rejects.toBeInstanceOf(
        NetworkRestrictedException,
      );

      expect(decided.map(({ outcome, reason, origin }) => [outcome, reason, origin])).toEqual([
        [ReleaseOutcome.DENIED, 'not_permitted', origin],
      ]);
      expect(decided[0]).toMatchObject({ resourceId: 5, userId: 7 });
      expect(services.gateHttp).not.toHaveBeenCalled();
      expect(services.startSession).not.toHaveBeenCalled();
    },
  );

  it('counts a refused door release once', async () => {
    const decided: ReleaseDecision[] = [];
    const services = { unlatchDoor: jest.fn() };
    const controller = await build(decided, services);

    await expect(controller.unlatchDoor(5, requestBy('api-token'))).rejects.toBeInstanceOf(NetworkRestrictedException);

    expect(decided.map(({ outcome, reason, origin }) => [outcome, reason, origin])).toEqual([
      [ReleaseOutcome.DENIED, 'not_permitted', 'api'],
    ]);
    expect(services.unlatchDoor).not.toHaveBeenCalled();
  });

  it('counts no decision for a refused project switch: a switch is not an attempt', async () => {
    const decided: ReleaseDecision[] = [];
    const services = { switchSessionProject: jest.fn() };
    const controller = await build(decided, services);

    await expect(
      controller.switchSessionProject(5, { mode: 'split', projectId: 3 } as never, requestBy('session')),
    ).rejects.toBeInstanceOf(NetworkRestrictedException);

    expect(decided).toEqual([]);
    expect(services.switchSessionProject).not.toHaveBeenCalled();
  });
});

describe('start readiness', () => {
  const refusal = { code: 'METER_NOT_CONFIGURED', meterId: 2, meterName: 'Energy', problems: ['ready-unreachable'] };
  const readiness = async (permissions: string[], refusals: object[]) => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ResourceUsageController],
      providers: [
        { provide: ResourceListVisibilityService, useValue: { canSee: jest.fn(async () => true) } },
        ...gateProviders,
        { provide: ResourceUsageService, useValue: { findStartSetupRefusals: jest.fn(async () => refusals) } },
        { provide: ResourceActivityVisibilityService, useValue: {} },
      ],
    }).compile();
    const request = { user: { id: 1, effectivePermissions: new Set(permissions) } } as AuthenticatedRequest;
    return moduleRef.get(ResourceUsageController).startReadiness(5, request);
  };

  it('explains the refusal to callers who may update resources', async () => {
    await expect(readiness(['resources.update'], [refusal])).resolves.toEqual({ ready: false, reasons: [refusal] });
  });

  it('tells everyone else only that the resource is not ready', async () => {
    await expect(readiness([], [refusal])).resolves.toEqual({ ready: false, reasons: [] });
  });

  it('is ready without refusals', async () => {
    await expect(readiness(['resources.update'], [])).resolves.toEqual({ ready: true, reasons: [] });
  });
});
