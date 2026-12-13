import { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { START_BLOCKED_LIVE_EVENT_TYPE } from '../../plugin-system/start-blocked/start-blocked.events';
import { ResourceChangedEvent } from '../events/resource-changed.event';
import { ResourceHealthChangedEvent } from '../health/events/resource-health-changed.event';
import { ResourceMaintenanceChangedEvent } from '../maintenances/events/resource-maintenance-changed.event';
import { ResourceMaintenanceStartedEvent } from '../maintenances/events/resource-maintenance-started.event';
import {
  ResourceSessionStartedEvent,
  ResourceUsageSessionEndedEvent,
  ResourceUsageSessionTakenOverEvent,
} from '../usage/events/resource-usage.events';
import { LiveTopicsService } from '../../live-updates/live-topics.service';
import { AUDIENCE_TTL_MS, ResourcesStatusAudienceService } from './resources-status-audience.service';
import { ResourcesStatusLiveTopicsProvider } from './resources-status-live-topics.provider';
import { ResourcesStatusLiveService } from './resources-status-live.service';

type Access = 'full' | 'anonymous' | 'none';

function setup(opts: { listVisible?: boolean; access?: Access } = {}) {
  const rules = { listVisible: opts.listVisible ?? true, access: opts.access ?? ('full' as Access) };
  const listVisibility = { canSeeAll: jest.fn(async (viewers: unknown[]) => viewers.map(() => rules.listVisible)) };
  const activity = { resolveViewers: jest.fn(async (users: unknown[]) => users.map(() => rules.access)) };
  const audience = new ResourcesStatusAudienceService(listVisibility as never, activity as never);
  const live = new ResourcesStatusLiveService();
  const provider = new ResourcesStatusLiveTopicsProvider(new LiveTopicsService(), live, audience);
  const received: Array<{ resourceId: number; eventType: string }> = [];
  const user = { id: 5, effectivePermissions: new Set(['resources.read']) } as unknown as AuthenticatedUser;
  const subscription = provider.source({ topic: 'resources-status' }, user).subscribe((e) => received.push(e.data));
  return { live, received, rules, listVisibility, activity, audience, user, subscription };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));
/** Lets the batch timer fire and the answers travel through the stream. */
const settle = async () => {
  for (let i = 0; i < 3; i++) await flush();
};
const health = () => new ResourceHealthChangedEvent(3, 'x', 'down' as never, 'r', 'up' as never);
const takeover = (previousUserId: number | null, newUserId: number) =>
  new ResourceUsageSessionTakenOverEvent(
    { id: 3, name: 'Lathe' },
    new Date(),
    { id: newUserId } as never,
    previousUserId === null ? null : ({ id: previousUserId } as never),
  );

afterEach(() => jest.restoreAllMocks());

describe('resources-status live topic', () => {
  it('is a user-scope topic', () => {
    const provider = new ResourcesStatusLiveTopicsProvider({} as never, {} as never, {} as never);
    expect(provider.topics).toEqual([{ topic: 'resources-status', scope: 'user' }]);
  });

  it('delivers a visible resource with exactly resourceId, eventType and timestamp', async () => {
    const { live, received } = setup();
    live.onHealthChanged(health());
    await settle();
    expect(received).toHaveLength(1);
    expect(Object.keys(received[0]).sort()).toEqual(['eventType', 'resourceId', 'timestamp']);
    expect(received[0]).toMatchObject({ resourceId: 3, eventType: ResourceHealthChangedEvent.EVENT_NAME });
  });

  it('drops events of a machine hidden from the list', async () => {
    const { live, received } = setup({ listVisible: false });
    live.onHealthChanged(health());
    await settle();
    expect(received).toEqual([]);
  });

  it('drops events when the viewer may not see activity, without asking the list rule', async () => {
    const { live, received, listVisibility } = setup({ access: 'none' });
    live.onHealthChanged(health());
    await settle();
    expect(received).toEqual([]);
    expect(listVisibility.canSeeAll).not.toHaveBeenCalled();
  });

  it('stops delivering once a revoked visibility outlives the cache window', async () => {
    const { live, received, rules } = setup();
    const start = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(start);
    live.onHealthChanged(health());
    await settle();
    expect(received).toHaveLength(1);

    rules.listVisible = false;
    live.onHealthChanged(health());
    await settle();
    expect(received).toHaveLength(2);

    jest.spyOn(Date, 'now').mockReturnValue(start + AUDIENCE_TTL_MS + 1);
    live.onHealthChanged(health());
    await settle();
    expect(received).toHaveLength(2);
  });

  it('stops delivering at once when a local access change clears the cache', async () => {
    const { live, received, rules, audience } = setup();
    live.onHealthChanged(health());
    await settle();
    rules.access = 'none';
    audience.onAccessChanged();
    live.onHealthChanged(health());
    await settle();
    expect(received).toHaveLength(1);
  });

  it('drops the event when the check fails, and asks again for the next one', async () => {
    const { live, received, activity } = setup();
    activity.resolveViewers.mockRejectedValueOnce(new Error('pool exhausted'));
    live.onHealthChanged(health());
    await settle();
    expect(received).toEqual([]);
    live.onHealthChanged(health());
    await settle();
    expect(received).toHaveLength(1);
    expect(activity.resolveViewers).toHaveBeenCalledTimes(2);
  });

  describe("the viewer's own session, without access", () => {
    it('delivers a session the viewer started', async () => {
      const { live, received } = setup({ access: 'none', listVisible: false });
      live.onSessionStarted(new ResourceSessionStartedEvent({ resourceId: 3, userId: 5 } as never));
      await settle();
      expect(received).toHaveLength(1);
    });

    it('delivers the end of the viewer session, and never the owner id', async () => {
      const { live, received } = setup({ access: 'none', listVisible: false });
      live.onSessionEnded({ usage: { resourceId: 3, userId: 5 } } as ResourceUsageSessionEndedEvent);
      live.onSessionEnded({ usage: { resourceId: 3, userId: 6 } } as ResourceUsageSessionEndedEvent);
      await settle();
      expect(received).toHaveLength(1);
      expect(received[0]).not.toHaveProperty('ownerUserIds');
      expect(Object.keys(received[0]).sort()).toEqual(['eventType', 'resourceId', 'timestamp']);
    });

    it('delivers a takeover of the viewer session, and drops one between others', async () => {
      const { live, received } = setup({ access: 'none', listVisible: false });
      live.onTakeover(takeover(5, 6));
      live.onTakeover(takeover(6, 7));
      live.onTakeover(takeover(null, 5));
      await settle();
      expect(received).toHaveLength(2);
    });
  });

  it.each([
    [
      'a maintenance change',
      (live: ResourcesStatusLiveService) =>
        live.onMaintenanceChanged(new ResourceMaintenanceChangedEvent(3, 1, 'created')),
      ResourceMaintenanceChangedEvent.EVENT_NAME,
    ],
    [
      'a plugin start-block change',
      (live: ResourcesStatusLiveService) => live.onStartBlockedChanged({ pluginName: 'p', resourceId: 3 }),
      START_BLOCKED_LIVE_EVENT_TYPE,
    ],
    [
      'an edited resource',
      (live: ResourcesStatusLiveService) => live.onResourceChanged(new ResourceChangedEvent(3)),
      ResourceChangedEvent.EVENT_NAME,
    ],
  ])('reports %s with its event type', async (_name, emit, eventType) => {
    const { live, received } = setup();
    emit(live);
    await settle();
    expect(received).toEqual([expect.objectContaining({ resourceId: 3, eventType })]);
  });

  it('reports a maintenance start for each resource', async () => {
    const { live, received } = setup();
    live.onMaintenanceStarted(new ResourceMaintenanceStartedEvent([1, 2]));
    await settle();
    expect(received.map((e) => e.resourceId)).toEqual([1, 2]);
  });

  it('asks the visibility rules once per viewer and machine within the cache window', async () => {
    const { live, listVisibility, activity, audience, user } = setup();
    for (let i = 0; i < 3; i++) live.onHealthChanged(health());
    await settle();
    expect(listVisibility.canSeeAll).toHaveBeenCalledTimes(1);
    expect(activity.resolveViewers).toHaveBeenCalledTimes(1);
    await audience.allowed(user, 3, Date.now() + AUDIENCE_TTL_MS + 1);
    expect(listVisibility.canSeeAll).toHaveBeenCalledTimes(2);
  });

  it('answers all viewers of one event with one check', async () => {
    const listVisibility = { canSeeAll: jest.fn(async (viewers: unknown[]) => viewers.map(() => true)) };
    const activity = { resolveViewers: jest.fn(async (users: unknown[]) => users.map(() => 'full')) };
    const audience = new ResourcesStatusAudienceService(listVisibility as never, activity as never);
    const live = new ResourcesStatusLiveService();
    const provider = new ResourcesStatusLiveTopicsProvider(new LiveTopicsService(), live, audience);
    const received: number[] = [];
    for (let id = 1; id <= 20; id++) {
      const viewer = { id, effectivePermissions: new Set(['resources.read']) } as unknown as AuthenticatedUser;
      provider.source({ topic: 'resources-status' }, viewer).subscribe(() => received.push(id));
    }
    live.onHealthChanged(health());
    await settle();
    expect(received).toHaveLength(20);
    expect(activity.resolveViewers).toHaveBeenCalledTimes(1);
    expect(activity.resolveViewers.mock.calls[0][0]).toHaveLength(20);
    expect(listVisibility.canSeeAll).toHaveBeenCalledTimes(1);
  });

  it('reaches other instances over the cluster bus, and passes nothing on for a maintenance start', () => {
    const handlers = new Map<string, (payload: unknown) => void>();
    const cluster = { enabled: true, bus: { on: (t: string, h: never) => handlers.set(t, h), broadcast: jest.fn() } };
    const live = new ResourcesStatusLiveService(cluster as never);
    const seen: unknown[] = [];
    live.signals.subscribe((s) => seen.push(s));
    live.onHealthChanged(health());
    expect(cluster.bus.broadcast).toHaveBeenCalledWith(
      'live:resources-status',
      expect.objectContaining({ event: expect.anything() }),
    );
    live.onMaintenanceStarted(new ResourceMaintenanceStartedEvent([1]));
    expect(cluster.bus.broadcast).toHaveBeenCalledTimes(1);
    handlers.get('live:resources-status')?.({
      event: { resourceId: 9, eventType: 'x', timestamp: 't' },
      ownerUserIds: [],
    });
    expect(seen).toHaveLength(3);
  });
});
