import { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { UserPermissionsChangedEvent } from '../../users-and-auth/rbac/events/user-permissions-changed.event';
import { ResourceChangedEvent } from '../events/resource-changed.event';
import { ResourceIntroducerChangedEvent } from '../introducers/events/resource-introducer-changed.event';
import {
  ResourceSessionStartedEvent,
  ResourceUsageSessionEndedEvent,
  ResourceUsageSessionTakenOverEvent,
} from '../usage/events/resource-usage.events';
import { ResourceListVisibilityService } from '../visibility/resource-list-visibility.service';
import {
  AUDIENCE_MAX_ENTRIES,
  AUDIENCE_TTL_MS,
  ResourcesStatusAudienceService,
} from './resources-status-audience.service';

const viewer = (id: number, permissions: string[] = ['resources.read']) =>
  ({ id, effectivePermissions: new Set(permissions) }) as unknown as AuthenticatedUser;

function setup() {
  const listVisibility = { canSeeAll: jest.fn(async (viewers: unknown[]) => viewers.map(() => true)) };
  const activity = { resolveViewers: jest.fn(async (users: unknown[]) => users.map(() => 'full')) };
  const audience = new ResourcesStatusAudienceService(listVisibility as never, activity as never);
  return { audience, listVisibility, activity };
}

describe('ResourcesStatusAudienceService', () => {
  it('answers concurrent viewers of one machine with one check, and each machine with its own', async () => {
    const { audience, listVisibility, activity } = setup();
    const answers = await Promise.all([
      ...[1, 2, 3].map((id) => audience.allowed(viewer(id), 7)),
      audience.allowed(viewer(1), 8),
    ]);
    expect(answers).toEqual([true, true, true, true]);
    expect(activity.resolveViewers).toHaveBeenCalledTimes(2);
    expect(activity.resolveViewers).toHaveBeenCalledWith([viewer(1), viewer(2), viewer(3)], 7);
    expect(listVisibility.canSeeAll).toHaveBeenCalledTimes(2);
  });

  it('asks the list rule only about viewers who may see activity, and combines both answers', async () => {
    const { audience, listVisibility, activity } = setup();
    activity.resolveViewers.mockResolvedValueOnce(['none', 'anonymous', 'full']);
    listVisibility.canSeeAll.mockResolvedValueOnce([true, false]);
    const answers = await Promise.all([1, 2, 3].map((id) => audience.allowed(viewer(id), 7)));
    expect(answers).toEqual([false, true, false]);
    expect(listVisibility.canSeeAll).toHaveBeenCalledWith([viewer(2), viewer(3)], 7);
  });

  it('tells apart two connections of one user with different permissions', async () => {
    const { audience, activity } = setup();
    activity.resolveViewers.mockResolvedValueOnce(['full', 'none']);
    const answers = await Promise.all([audience.allowed(viewer(1), 7), audience.allowed(viewer(1, []), 7)]);
    expect(answers).toEqual([true, false]);
  });

  it('answers every viewer of a failed batch with false and remembers none of it', async () => {
    const { audience, activity } = setup();
    activity.resolveViewers.mockRejectedValueOnce(new Error('db down'));
    expect(await Promise.all([audience.allowed(viewer(1), 7), audience.allowed(viewer(2), 7)])).toEqual([false, false]);
    expect(await audience.allowed(viewer(1), 7)).toBe(true);
    expect(activity.resolveViewers).toHaveBeenCalledTimes(2);
  });

  describe('drops cached answers when access changes on this instance', () => {
    const ask = async (audience: ResourcesStatusAudienceService) => {
      await audience.allowed(viewer(1), 7);
      await audience.allowed(viewer(2), 7);
      await audience.allowed(viewer(1), 8);
    };

    it.each([
      ['an introduction', (a: ResourcesStatusAudienceService) => a.onAccessChanged(), 6],
      [
        'every permission',
        (a: ResourcesStatusAudienceService) => a.onPermissionsChanged(new UserPermissionsChangedEvent()),
        6,
      ],
      [
        "one user's permissions",
        (a: ResourcesStatusAudienceService) => a.onPermissionsChanged(new UserPermissionsChangedEvent(1)),
        5,
      ],
      ['a machine', (a: ResourcesStatusAudienceService) => a.onResourceChanged(new ResourceChangedEvent(7)), 5],
      [
        "a user's session start",
        (a: ResourcesStatusAudienceService) =>
          a.onSessionChanged(new ResourceSessionStartedEvent({ resourceId: 7, userId: 2 } as never)),
        4,
      ],
      [
        "a user's session end",
        (a: ResourcesStatusAudienceService) =>
          a.onSessionChanged(new ResourceUsageSessionEndedEvent({ resourceId: 7, userId: 1 } as never, null)),
        4,
      ],
      [
        'a takeover between two users',
        (a: ResourcesStatusAudienceService) =>
          a.onTakeover(
            new ResourceUsageSessionTakenOverEvent(
              { id: 7, name: 'Lathe' },
              new Date(),
              { id: 2 } as never,
              {
                id: 1,
              } as never,
            ),
          ),
        5,
      ],
      [
        'an introducer of a machine',
        (a: ResourcesStatusAudienceService) => a.onIntroducerChanged(new ResourceIntroducerChangedEvent(7, 2)),
        4,
      ],
    ])('%s', async (_name, change, checks) => {
      const { audience, activity } = setup();
      await ask(audience);
      expect(activity.resolveViewers).toHaveBeenCalledTimes(3);
      change(audience);
      await ask(audience);
      expect(activity.resolveViewers).toHaveBeenCalledTimes(checks);
    });
  });

  it('keeps at most the bound, dropping expired answers first and then the oldest', async () => {
    const { audience, activity } = setup();
    const start = Date.now();
    await audience.allowed(viewer(1), 1, start - AUDIENCE_TTL_MS);
    await audience.allowed(viewer(2), 1, start);
    await Promise.all(
      Array.from({ length: AUDIENCE_MAX_ENTRIES - 2 }, (_, index) => audience.allowed(viewer(100 + index), 2, start)),
    );
    // One over the bound: only the expired answer goes; the oldest live one is kept.
    await audience.allowed(viewer(3), 1, start);
    const calls = activity.resolveViewers.mock.calls.length;
    await audience.allowed(viewer(2), 1, start);
    expect(activity.resolveViewers).toHaveBeenCalledTimes(calls);
    // Now full of live answers: the next one pushes out the oldest (viewer 2) alone.
    await audience.allowed(viewer(4), 1, start);
    await audience.allowed(viewer(100), 2, start);
    expect(activity.resolveViewers).toHaveBeenCalledTimes(calls + 1);
    await audience.allowed(viewer(2), 1, start);
    expect(activity.resolveViewers).toHaveBeenCalledTimes(calls + 2);
  });
});

describe('ResourceListVisibilityService.canSeeAll', () => {
  it('asks the store once for the narrowed viewers and not at all for those who see every machine', async () => {
    const settings = { getResourceListVisibility: jest.fn(async () => 'permitted-only') };
    const store = { permittedUserIds: jest.fn(async () => [2]) };
    const service = new ResourceListVisibilityService(settings as never, store as never);
    const manager = viewer(1, ['resources.read', 'resources.update']);
    expect(await service.canSeeAll([manager, viewer(2), viewer(3)], 7)).toEqual([true, true, false]);
    expect(store.permittedUserIds).toHaveBeenCalledTimes(1);
    expect(store.permittedUserIds).toHaveBeenCalledWith(7, [2, 3]);
    store.permittedUserIds.mockClear();
    expect(await service.canSeeAll([manager], 7)).toEqual([true]);
    expect(store.permittedUserIds).not.toHaveBeenCalled();
  });
});
