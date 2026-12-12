import { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { ResourceHealthChangedEvent } from '../health/events/resource-health-changed.event';
import { ResourceMaintenanceStartedEvent } from '../maintenances/events/resource-maintenance-started.event';
import { ResourceUsageSessionEndedEvent } from '../usage/events/resource-usage.events';
import { LiveTopicsService } from '../../live-updates/live-topics.service';
import { AUDIENCE_TTL_MS, ResourcesStatusAudienceService } from './resources-status-audience.service';
import { ResourcesStatusLiveTopicsProvider } from './resources-status-live-topics.provider';
import { ResourcesStatusLiveService } from './resources-status-live.service';

type Access = 'full' | 'anonymous' | 'none';

function setup(opts: { listVisible?: boolean; access?: Access } = {}) {
  const listVisibility = { canSee: jest.fn(async () => opts.listVisible ?? true) };
  const activity = { resolve: jest.fn(async () => opts.access ?? 'full') };
  const audience = new ResourcesStatusAudienceService(listVisibility as never, activity as never);
  const live = new ResourcesStatusLiveService();
  const provider = new ResourcesStatusLiveTopicsProvider(new LiveTopicsService(), live, audience);
  const received: object[] = [];
  const user = { id: 5 } as AuthenticatedUser;
  const subscription = provider.source({ topic: 'resources-status' }, user).subscribe((e) => received.push(e.data));
  return { live, received, listVisibility, activity, audience, user, subscription };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));
const health = () => new ResourceHealthChangedEvent(3, 'x', 'down' as never, 'r', 'up' as never);

describe('resources-status live topic', () => {
  it('is a user-scope topic', () => {
    const provider = new ResourcesStatusLiveTopicsProvider({} as never, {} as never, {} as never);
    expect(provider.topics).toEqual([{ topic: 'resources-status', scope: 'user' }]);
  });

  it('delivers a visible resource with exactly resourceId, eventType and timestamp', async () => {
    const { live, received } = setup();
    live.onHealthChanged(health());
    await flush();
    expect(received).toHaveLength(1);
    expect(Object.keys(received[0]).sort()).toEqual(['eventType', 'resourceId', 'timestamp']);
    expect(received[0]).toMatchObject({ resourceId: 3, eventType: ResourceHealthChangedEvent.EVENT_NAME });
  });

  it('drops events of a machine hidden from the list', async () => {
    const { live, received } = setup({ listVisible: false });
    live.onHealthChanged(health());
    await flush();
    expect(received).toEqual([]);
  });

  it('drops events when the viewer may not see activity', async () => {
    const { live, received } = setup({ access: 'none' });
    live.onHealthChanged(health());
    await flush();
    expect(received).toEqual([]);
  });

  it('still delivers the end of the viewer own session without access, and never the owner id', async () => {
    const { live, received } = setup({ access: 'none', listVisible: false });
    live.onSessionEnded({ usage: { resourceId: 3, userId: 5 } } as ResourceUsageSessionEndedEvent);
    live.onSessionEnded({ usage: { resourceId: 3, userId: 6 } } as ResourceUsageSessionEndedEvent);
    await flush();
    expect(received).toHaveLength(1);
    expect(received[0]).not.toHaveProperty('ownerUserIds');
    expect(Object.keys(received[0]).sort()).toEqual(['eventType', 'resourceId', 'timestamp']);
  });

  it('reports a maintenance start for each resource', async () => {
    const { live, received } = setup();
    live.onMaintenanceStarted(new ResourceMaintenanceStartedEvent([1, 2]));
    await flush();
    expect(received.map((e) => (e as { resourceId: number }).resourceId)).toEqual([1, 2]);
  });

  it('asks the visibility rules once per viewer and machine within the cache window', async () => {
    const { live, listVisibility, activity, audience, user } = setup();
    for (let i = 0; i < 3; i++) live.onHealthChanged(health());
    await flush();
    expect(listVisibility.canSee).toHaveBeenCalledTimes(1);
    expect(activity.resolve).toHaveBeenCalledTimes(1);
    const later = Date.now() + AUDIENCE_TTL_MS + 1;
    await audience.allowed(user, 3, later);
    expect(listVisibility.canSee).toHaveBeenCalledTimes(2);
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
