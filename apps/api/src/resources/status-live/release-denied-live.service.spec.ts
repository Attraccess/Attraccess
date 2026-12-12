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

function setup() {
  const events = { publishToResource: jest.fn() };
  const users = {
    findOne: jest.fn(async () => ({ id: 9, username: 'ada', firstName: 'Ada', lastName: 'Lovelace' })),
  };
  const service = new ReleaseDeniedLiveService(events as never, users as never);
  return { service, events, users };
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
});
