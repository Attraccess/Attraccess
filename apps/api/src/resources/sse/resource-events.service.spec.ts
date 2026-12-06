import {
  ResourceHealthStatus,
  ResourceType,
  ResourceUsageAction,
  type ResourceRecord as Resource,
  type UsageSession as ResourceUsage,
  type UserRecord as User,
} from '@attraccess/application-models';
import { EventEmitter2, EventEmitterModule } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { ResourceEventsService } from './resource-events.service';
import { RESOURCE_STORE } from '../resource-store.port';
import {
  ResourceSessionStartedEvent,
  ResourceUsageProjectReassignedEvent,
  ResourceUsageProjectSwitchedEvent,
  ResourceUsageSessionEndedEvent,
  ResourceUsageSessionExtendedEvent,
  ResourceUsageSessionTakenOverEvent,
} from '../usage/events/resource-usage.events';
import { ResourceFlowChangedEvent } from '../flows/events/resource-flow-changed.event';
import { ResourceHealthChangedEvent } from '../health/events/resource-health-changed.event';
import { isActiveUsage } from '../usage/sessions/active-usage';
import { expectOnlyUserSummaries, sessionWithPrivateUsers } from '../usage/dtos/usage-session-response.test-fixture';
import { UsageSessionRecords } from '../usage/sessions/usage-session-records';
import { USAGE_SESSION_STORE } from '../usage/usage-session-store.port';
import { ProjectsService } from '../../projects/projects.service';

const flush = () => new Promise<void>((done) => setImmediate(done));

/** A published, running usage session; override fields to describe other rows. */
const row = (overrides: Partial<ResourceUsage> = {}) =>
  ({
    resourceId: 1,
    usageAction: ResourceUsageAction.Usage,
    isFinalized: true,
    lifecyclePending: false,
    endTime: null,
    ...overrides,
  }) as ResourceUsage;

const createService = (options: { resource?: Partial<Resource>; usages?: ResourceUsage[] } = {}) => {
  const resource = { id: 1, type: ResourceType.Machine, maxParallelSessions: 1, ...options.resource };
  const usages = options.usages ?? [];
  const store = {
    existingIds: jest.fn(async (ids: number[]) => ids.filter((id) => id === resource.id)),
    findCapacity: jest.fn(async () => resource),
    countActiveSessions: jest.fn(
      async (resourceId: number) =>
        usages.filter((usage) => usage.resourceId === resourceId && isActiveUsage(usage)).length,
    ),
  };
  const service = new ResourceEventsService(store as never);
  // The capacity read and the session count, under the names the tests below use.
  return {
    service,
    resourceRepository: { findOne: store.findCapacity },
    usageRepository: { count: store.countActiveSessions },
  };
};

const startedEvent = (overrides: Partial<ResourceUsage> = {}) =>
  new ResourceSessionStartedEvent({ resource: { id: 1 }, ...overrides } as ResourceUsage);

describe('resource initial state and subject cleanup', () => {
  it('delivers initial state only to the new consumer and releases the subject immediately', async () => {
    const { service } = createService({ usages: [row()] });
    const first = jest.fn(),
      second = jest.fn();
    const a = (await service.subscribeResource(1)).subscribe(first);
    await flush();
    const b = (await service.subscribeResource(1)).subscribe(second);
    await flush();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenCalledWith({
      data: expect.objectContaining({ resourceId: 1, inUse: true, activeSessionCount: 1, maxParallelSessions: 1 }),
    });
    a.unsubscribe();
    b.unsubscribe();
    expect(service['resourceSubjects'].size).toBe(0);
  });

  it('does not deliver pending initial state after disconnect', async () => {
    let resolve!: (value: number) => void;
    const { service, usageRepository } = createService();
    usageRepository.count.mockReturnValueOnce(new Promise<number>((r) => (resolve = r)));
    const callback = jest.fn();
    const sub = (await service.subscribeResource(1)).subscribe(callback);
    sub.unsubscribe();
    resolve(0);
    await flush();
    expect(callback).not.toHaveBeenCalled();
    expect(service['resourceSubjects'].size).toBe(0);
  });

  it('does not let a delayed initial read override a newer usage event', async () => {
    let resolve!: (value: number) => void;
    const { service, usageRepository } = createService({ usages: [row()] });
    usageRepository.count.mockReturnValueOnce(new Promise<number>((r) => (resolve = r)));
    const callback = jest.fn();
    const sub = (await service.subscribeResource(1)).subscribe(callback);
    service.handleResourceUsage(startedEvent());
    resolve(0);
    await flush();
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledWith({
      data: expect.objectContaining({ inUse: true, eventType: ResourceSessionStartedEvent.EVENT_NAME }),
    });
    sub.unsubscribe();
    expect(service['resourceSubjects'].size).toBe(0);
  });
});

describe('slot state reads', () => {
  it('reads nothing from the database for events on a resource nobody follows', async () => {
    const { service, resourceRepository, usageRepository } = createService({ usages: [row()] });
    service.handleResourceUsage(startedEvent());
    service.handleResourceSessionEnded(
      new ResourceUsageSessionEndedEvent({ id: 3, resourceId: 1, userId: 42 } as ResourceUsage, null),
    );
    service.handleResourceUsageTakenOver(
      new ResourceUsageSessionTakenOverEvent({ id: 1, name: 'Lathe' }, new Date(), { id: 7 } as User, null),
    );
    service.handleResourceHealthChanged(
      new ResourceHealthChangedEvent(1, 'power', ResourceHealthStatus.UNHEALTHY, null, null),
    );
    await flush();
    expect(resourceRepository.findOne).not.toHaveBeenCalled();
    expect(usageRepository.count).not.toHaveBeenCalled();
    expect(service['emitQueues'].size).toBe(0);
  });

  it('skips the read for a queued event whose last subscriber has left', async () => {
    const { service, usageRepository } = createService();
    const sub = (await service.subscribeResource(1)).subscribe(jest.fn());
    await flush();
    usageRepository.count.mockClear();
    service.handleResourceUsage(startedEvent());
    sub.unsubscribe();
    await flush();
    expect(usageRepository.count).not.toHaveBeenCalled();
  });

  it('counts only published, running usage sessions, like GET usage/active', async () => {
    const { service, usageRepository } = createService({
      resource: { maxParallelSessions: 5 },
      usages: [
        row(),
        row({ endTime: new Date() }),
        row({ lifecyclePending: true }),
        row({ isFinalized: false }),
        row({ usageAction: ResourceUsageAction.DoorUnlock }),
        row({ resourceId: 2 }),
      ],
    });
    const callback = jest.fn();
    const sub = (await service.subscribeResource(1)).subscribe(callback);
    await flush();
    expect(usageRepository.count).toHaveBeenCalledWith(1);
    expect(callback).toHaveBeenCalledWith({
      data: expect.objectContaining({ inUse: true, activeSessionCount: 1, maxParallelSessions: 5 }),
    });
    sub.unsubscribe();
  });

  it('reports a limit of 1 for doors', async () => {
    const { service } = createService({ resource: { type: ResourceType.Door, maxParallelSessions: 4 } });
    const callback = jest.fn();
    const sub = (await service.subscribeResource(1)).subscribe(callback);
    await flush();
    expect(callback).toHaveBeenCalledWith({ data: expect.objectContaining({ maxParallelSessions: 1 }) });
    sub.unsubscribe();
  });
});

describe('session and health events', () => {
  const open = async (options: Parameters<typeof createService>[0] = {}) => {
    const created = createService(options);
    const callback = jest.fn();
    const sub = (await created.service.subscribeResource(1)).subscribe(callback);
    await flush();
    callback.mockClear();
    return { ...created, callback, sub };
  };

  it('tells viewers that the flows of the resource changed', async () => {
    const { service, callback, sub } = await open();
    service.handleResourceFlowChanged(new ResourceFlowChangedEvent(1));
    await flush();
    expect(callback).toHaveBeenCalledWith({
      data: expect.objectContaining({ eventType: 'resource.flow.changed', resourceId: 1 }),
    });
    sub.unsubscribe();
  });

  it('names only the id of the ended session owner', async () => {
    const { service, callback, sub } = await open();
    service.handleResourceSessionEnded(
      new ResourceUsageSessionEndedEvent({ id: 3, resourceId: 1, userId: 42 } as ResourceUsage, null),
    );
    await flush();
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledWith({
      data: {
        eventType: ResourceUsageSessionEndedEvent.EVENT_NAME,
        resourceId: 1,
        inUse: false,
        activeSessionCount: 0,
        maxParallelSessions: 1,
        ownerUserId: 42,
      },
    });
    sub.unsubscribe();
  });

  it('tells viewers that a session was extended, naming only its owner and keeping the slot state', async () => {
    const { service, callback, sub } = await open({ usages: [row({ id: 3, userId: 42 })] });
    service.handleResourceSessionExtended(
      new ResourceUsageSessionExtendedEvent({
        id: 3,
        resourceId: 1,
        userId: 42,
        user: { id: 42, username: 'owner', email: 'owner@example.com' },
        autoEndAt: new Date('2026-06-04T13:00:00.000Z'),
      } as unknown as ResourceUsage),
    );
    await flush();
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledWith({
      data: {
        eventType: ResourceUsageSessionExtendedEvent.EVENT_NAME,
        resourceId: 1,
        inUse: true,
        activeSessionCount: 1,
        maxParallelSessions: 1,
        ownerUserId: 42,
      },
    });
    sub.unsubscribe();
  });

  it('reads nothing for an extension on a resource nobody follows', async () => {
    const { service, resourceRepository } = createService();
    service.handleResourceSessionExtended(
      new ResourceUsageSessionExtendedEvent({ id: 3, resourceId: 1, userId: 42 } as ResourceUsage),
    );
    await flush();
    expect(resourceRepository.findOne).not.toHaveBeenCalled();
  });

  it('never reports inUse:false while other sessions remain and carries count and limit', async () => {
    const { service, callback, sub } = await open({
      resource: { maxParallelSessions: 3 },
      usages: [row(), row(), row({ endTime: new Date() }), row({ lifecyclePending: true })],
    });
    service.handleResourceSessionEnded(
      new ResourceUsageSessionEndedEvent({ id: 3, resourceId: 1, userId: 42 } as ResourceUsage, null),
    );
    await flush();
    expect(callback).toHaveBeenCalledWith({
      data: expect.objectContaining({ inUse: true, activeSessionCount: 2, maxParallelSessions: 3 }),
    });
    sub.unsubscribe();
  });

  it('reports session_started events, such as door actions stored already ended, as started', async () => {
    const { service, callback, sub } = await open();
    service.handleResourceUsage(startedEvent({ usageAction: ResourceUsageAction.DoorUnlock, endTime: new Date() }));
    await flush();
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback.mock.calls[0][0].data).toMatchObject({
      eventType: ResourceSessionStartedEvent.EVENT_NAME,
      inUse: false,
      activeSessionCount: 0,
    });
    sub.unsubscribe();
  });

  it('carries the started session with its users as summaries only and without the billing factor', async () => {
    const { service, callback, sub } = await open();
    service.handleResourceUsage(
      new ResourceSessionStartedEvent(sessionWithPrivateUsers({ resource: { id: 1 } as Resource })),
    );
    await flush();
    const { usage, eventType } = callback.mock.calls[0][0].data;
    expect(eventType).toBe(ResourceSessionStartedEvent.EVENT_NAME);
    expect(usage).toMatchObject({ id: 10, user: { id: 2, username: 'user-2' } });
    // Every viewer of the feed gets the same payload (SSE and the live-updates `resource` topic alike).
    expect(expectOnlyUserSummaries(usage)).toEqual([
      '$.user',
      '$.supervisorUser',
      '$.project.owner',
      '$.formSubmissions[0].user',
    ]);
    expect(usage).not.toHaveProperty('billingFactor');
    expect(usage).not.toHaveProperty('billingTransaction');
    sub.unsubscribe();
  });

  it('sends exactly one session_ended for the events emitted when a session ends', async () => {
    const { service, callback, sub } = await open({ resource: { maxParallelSessions: 2 }, usages: [row()] });
    // The usage service announces an end only through ResourceUsageSessionEndedEvent.
    service.handleResourceSessionEnded(
      new ResourceUsageSessionEndedEvent({ id: 3, resourceId: 1, userId: 42, endTime: new Date() } as ResourceUsage, {
        id: 42,
        username: 'owner',
      }),
    );
    await flush();
    const types = callback.mock.calls.map(([event]) => event.data.eventType);
    expect(types).toEqual([ResourceUsageSessionEndedEvent.EVENT_NAME]);
    expect(callback.mock.calls[0][0].data).toMatchObject({ inUse: true, activeSessionCount: 1 });
    sub.unsubscribe();
  });

  it('names only the previous owner on a take-over, never the new one', async () => {
    const { service, callback, sub } = await open({ usages: [row({ userId: 7 })] });
    service.handleResourceUsageTakenOver(
      new ResourceUsageSessionTakenOverEvent(
        { id: 1, name: 'Lathe' },
        new Date(),
        { id: 7, username: 'newcomer' } as User,
        { id: 42, username: 'previous' } as User,
      ),
    );
    await flush();
    const { data } = callback.mock.calls[0][0];
    expect(data).toEqual({
      eventType: ResourceUsageSessionTakenOverEvent.EVENT_NAME,
      resourceId: 1,
      inUse: true,
      activeSessionCount: 1,
      maxParallelSessions: 1,
      ownerUserId: 42,
    });
    expect(JSON.stringify(data)).not.toContain('newcomer');
    sub.unsubscribe();
  });

  it('adds slot state to health changes', async () => {
    const { service, callback, sub } = await open({ resource: { maxParallelSessions: 2 }, usages: [row()] });
    service.handleResourceHealthChanged(
      new ResourceHealthChangedEvent(1, 'power', ResourceHealthStatus.UNHEALTHY, 'no heartbeat', null),
    );
    await flush();
    expect(callback).toHaveBeenCalledWith({
      data: {
        eventType: ResourceHealthChangedEvent.EVENT_NAME,
        resourceId: 1,
        identifier: 'power',
        status: ResourceHealthStatus.UNHEALTHY,
        reason: 'no heartbeat',
        previousStatus: null,
        inUse: true,
        activeSessionCount: 1,
        maxParallelSessions: 2,
      },
    });
    sub.unsubscribe();
  });
});

// ATT-1421: viewers refetch the running session when its project changes, either way; the owner hears it too.
describe('project changes of a running session', () => {
  /** The service in a module with the app's event emitter, so an emitted event reaches it through @OnEvent. */
  async function following() {
    const store = {
      existingIds: jest.fn(async (ids: number[]) => ids.filter((id) => id === 1)),
      findCapacity: jest.fn(async () => ({ id: 1, type: ResourceType.Machine, maxParallelSessions: 1 })),
      countActiveSessions: jest.fn(async () => 1),
    };
    const moduleRef = await Test.createTestingModule({
      imports: [EventEmitterModule.forRoot()],
      providers: [ResourceEventsService, { provide: RESOURCE_STORE, useValue: store }],
    }).compile();
    const app = moduleRef.createNestApplication();
    await app.init();
    const callback = jest.fn();
    const sub = (await app.get(ResourceEventsService).subscribeResource(1)).subscribe(callback);
    await flush();
    callback.mockClear();
    return { app, sub, callback, events: app.get(EventEmitter2) };
  }

  it.each([
    [
      ResourceUsageProjectReassignedEvent.EVENT_NAME,
      new ResourceUsageProjectReassignedEvent(1, 42, 3, 1, 2, new Date()),
    ],
    [
      ResourceUsageProjectSwitchedEvent.EVENT_NAME,
      new ResourceUsageProjectSwitchedEvent(1, 42, 3, 4, 1, 2, new Date()),
    ],
  ])('sends %s with the slot state, naming only the owner', async (eventType, event) => {
    const { app, sub, callback, events } = await following();

    events.emit(eventType, event);
    await flush();

    expect(callback.mock.calls).toEqual([
      [
        {
          data: {
            eventType,
            resourceId: 1,
            inUse: true,
            activeSessionCount: 1,
            maxParallelSessions: 1,
            ownerUserId: 42,
          },
        },
      ],
    ]);
    sub.unsubscribe();
    await app.close();
  });
});

// ATT-1498: changing the project of an ended session reaches the open resource pages of other tabs and devices.
describe('project changes of an ended session', () => {
  it('sends resource.usage.project_reassigned to the followers of the resource, naming only the owner', async () => {
    const ended = row({
      id: 3,
      userId: 42,
      projectId: 1,
      startTime: new Date('2026-08-28T10:00:00.000Z'),
      endTime: new Date('2026-08-28T11:00:00.000Z'),
    });
    const sessions = {
      findSessionForProjectChange: jest.fn(async () => ended),
      assignProject: jest.fn(async (_usageId: number, projectId: number | null) => ({ ...ended, projectId })),
    };
    const resources = {
      existingIds: jest.fn(async (ids: number[]) => ids.filter((id) => id === 1)),
      findCapacity: jest.fn(async () => ({ id: 1, type: ResourceType.Machine, maxParallelSessions: 1 })),
      countActiveSessions: jest.fn(async () => 0),
    };
    const moduleRef = await Test.createTestingModule({
      imports: [EventEmitterModule.forRoot()],
      providers: [
        ResourceEventsService,
        UsageSessionRecords,
        { provide: RESOURCE_STORE, useValue: resources },
        { provide: USAGE_SESSION_STORE, useValue: sessions },
        { provide: ProjectsService, useValue: { findOneById: jest.fn(async () => ({ id: 2 })) } },
      ],
    }).compile();
    const app = moduleRef.createNestApplication();
    await app.init();
    const callback = jest.fn();
    const sub = (await app.get(ResourceEventsService).subscribeResource(1)).subscribe(callback);
    await flush();
    callback.mockClear();

    await app.get(UsageSessionRecords).updateSessionProject(1, 3, { id: 42 }, { projectId: 2 });
    await flush();

    expect(callback.mock.calls).toEqual([
      [
        {
          data: {
            eventType: ResourceUsageProjectReassignedEvent.EVENT_NAME,
            resourceId: 1,
            inUse: false,
            activeSessionCount: 0,
            maxParallelSessions: 1,
            ownerUserId: 42,
          },
        },
      ],
    ]);
    sub.unsubscribe();
    await app.close();
  });
});
