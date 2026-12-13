import { ReleaseOutcome, type ReleaseDecision } from '@attraccess/application-models';
import { ResourceReleaseDecisionEvent } from '../release-decisions/release-decision.event';
import { ReleaseDeniedLiveService } from './release-denied-live.service';

const AT = new Date('2026-12-12T10:00:00.000Z');

function decision(overrides: Partial<ReleaseDecision> = {}): ResourceReleaseDecisionEvent {
  return new ResourceReleaseDecisionEvent({
    resourceId: 4,
    outcome: ReleaseOutcome.DENIED,
    reason: 'no_introduction',
    userId: 9,
    origin: 'reader',
    at: AT,
    ...overrides,
  });
}

type FoundUser = { id: number; username: string; firstName: string | null; lastName: string | null } | null;

function setup(cluster?: object) {
  const events = { publishToResource: jest.fn() };
  const users = {
    findOne: jest.fn(async (): Promise<FoundUser> => ({
      id: 9,
      username: 'ada',
      firstName: 'Ada',
      lastName: 'Lovelace',
    })),
  };
  const service = new ReleaseDeniedLiveService(events as never, users as never, cluster as never);
  return { service, events, users };
}

function clusterBus() {
  const handlers = new Map<string, (payload: unknown) => void>();
  const cluster = {
    enabled: true,
    bus: { on: jest.fn((type: string, handler: never) => handlers.set(type, handler)), broadcast: jest.fn() },
  };
  return { cluster, handlers };
}

describe('ReleaseDeniedLiveService', () => {
  it.each(['reader', 'plugin_reader'] as const)(
    'forwards a denial from a %s with the resolved name',
    async (origin) => {
      const { service, events } = setup();
      await service.onDecision(decision({ origin }));
      expect(events.publishToResource).toHaveBeenCalledWith(4, {
        resourceId: 4,
        eventType: 'release_denied',
        reason: 'no_introduction',
        origin,
        userId: 9,
        userName: 'Ada Lovelace',
        at: AT.toISOString(),
      });
    },
  );

  it.each(['web', 'api', 'supervision'] as const)('ignores a denial from %s', async (origin) => {
    const { service, events } = setup();
    await service.onDecision(decision({ origin }));
    expect(events.publishToResource).not.toHaveBeenCalled();
  });

  it('ignores granted attempts', async () => {
    const { service, events } = setup();
    await service.onDecision(decision({ outcome: ReleaseOutcome.GRANTED, reason: null }));
    expect(events.publishToResource).not.toHaveBeenCalled();
  });

  it('sends an unknown card without user fields and without a lookup', async () => {
    const { service, events, users } = setup();
    await service.onDecision(decision({ userId: null, reason: 'unknown_card' }));
    expect(users.findOne).not.toHaveBeenCalled();
    const sent = events.publishToResource.mock.calls[0][1];
    expect(sent).not.toHaveProperty('userId');
    expect(sent).not.toHaveProperty('userName');
  });

  it('does not throw when the lookup fails', async () => {
    const { service, events, users } = setup();
    users.findOne.mockRejectedValueOnce(new Error('db down'));
    await expect(service.onDecision(decision())).resolves.toBeUndefined();
    expect(events.publishToResource).not.toHaveBeenCalled();
  });

  it('sends no user when the card owner no longer exists', async () => {
    const { service, events, users } = setup();
    users.findOne.mockResolvedValueOnce(null);
    await service.onDecision(decision());
    const sent = events.publishToResource.mock.calls[0][1];
    expect(sent).not.toHaveProperty('userId');
    expect(sent).not.toHaveProperty('userName');
  });

  it.each([
    [{ firstName: null, lastName: null }, 'ada'],
    [{ firstName: '  ', lastName: ' ' }, 'ada'],
    [{ firstName: ' Ada ', lastName: null }, 'Ada'],
  ])('names the person %j as %s', async (names, userName) => {
    const { service, events, users } = setup();
    users.findOne.mockResolvedValueOnce({ id: 9, username: 'ada', ...names });
    await service.onDecision(decision());
    expect(events.publishToResource.mock.calls[0][1]).toMatchObject({ userId: 9, userName });
  });

  it('tells the other instances, which pass it to the open pages of the machine', async () => {
    const { cluster, handlers } = clusterBus();
    const { service, events } = setup(cluster);
    await service.onDecision(decision());
    const sent = events.publishToResource.mock.calls[0][1];
    expect(cluster.bus.broadcast).toHaveBeenCalledWith('live:resource-release-denied', sent);

    const other = setup(cluster);
    handlers.get('live:resource-release-denied')?.(sent);
    expect(other.events.publishToResource).toHaveBeenCalledWith(4, sent);
  });

  it('tells nobody, other instances included, when the lookup fails', async () => {
    const { cluster } = clusterBus();
    const { service, events, users } = setup(cluster);
    users.findOne.mockRejectedValueOnce(new Error('db down'));
    await service.onDecision(decision());
    expect(events.publishToResource).not.toHaveBeenCalled();
    expect(cluster.bus.broadcast).not.toHaveBeenCalled();
  });
});
