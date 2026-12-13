import { ReleaseOutcome, type ReleaseDecision } from '@attraccess/application-models';
import { ResourceReleaseDecisionEvent } from '../release-decisions/release-decision.event';
import { ReleaseDeniedLiveService, type ReleaseDeniedSignal } from './release-denied-live.service';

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

function clusterBus() {
  const handlers = new Map<string, (payload: unknown) => void>();
  const cluster = {
    enabled: true,
    bus: { on: jest.fn((type: string, handler: never) => handlers.set(type, handler)), broadcast: jest.fn() },
  };
  return { cluster, handlers };
}

function setup(cluster?: object) {
  const service = new ReleaseDeniedLiveService(cluster as never);
  const signals: ReleaseDeniedSignal[] = [];
  service.signals.subscribe((signal) => signals.push(signal));
  return { service, signals };
}

describe('ReleaseDeniedLiveService', () => {
  it.each(['reader', 'plugin_reader'] as const)(
    'forwards a denial from a %s to its owner, without a name',
    (origin) => {
      const { service, signals } = setup();
      service.onDecision(decision({ origin }));
      expect(signals).toEqual([
        {
          ownerUserId: 9,
          event: {
            resourceId: 4,
            eventType: 'release_denied',
            reason: 'no_introduction',
            origin,
            at: AT.toISOString(),
          },
        },
      ]);
      expect(Object.keys(signals[0].event)).not.toEqual(expect.arrayContaining(['userId', 'userName']));
    },
  );

  it.each(['web', 'api', 'supervision'] as const)('ignores a denial from %s', (origin) => {
    const { service, signals } = setup();
    service.onDecision(decision({ origin }));
    expect(signals).toEqual([]);
  });

  it('ignores granted attempts', () => {
    const { service, signals } = setup();
    service.onDecision(decision({ outcome: ReleaseOutcome.GRANTED, reason: null }));
    expect(signals).toEqual([]);
  });

  it('drops a card nobody owns before it enters the stream, also on the cluster bus', () => {
    const { cluster } = clusterBus();
    const { service, signals } = setup(cluster);
    service.onDecision(decision({ userId: null, reason: 'unknown_card' }));
    expect(signals).toEqual([]);
    expect(cluster.bus.broadcast).not.toHaveBeenCalled();
  });

  it('tells the other instances, which feed it into their own stream', () => {
    const { cluster, handlers } = clusterBus();
    const { service, signals } = setup(cluster);
    service.onDecision(decision());
    expect(cluster.bus.broadcast).toHaveBeenCalledWith('live:release-denied', signals[0]);

    const other = setup(cluster);
    handlers.get('live:release-denied')?.(signals[0]);
    expect(other.signals).toEqual([signals[0]]);
  });

  it('drops a malformed bus message and passes on only the known fields of a valid one', () => {
    const { cluster, handlers } = clusterBus();
    const { signals } = setup(cluster);
    const receive = (payload: unknown) => (handlers.get('live:release-denied') as (p: unknown) => void)(payload);
    receive(null);
    receive({ ownerUserId: '7', event: { resourceId: 3, origin: 'reader', at: 'x' } });
    receive({ ownerUserId: 7 });
    expect(signals).toEqual([]);

    receive({
      ownerUserId: 7,
      event: { resourceId: 3, eventType: 'other', reason: 'in_use', origin: 'reader', at: 'x', userName: 'Ada' },
    });
    expect(signals).toEqual([
      {
        ownerUserId: 7,
        event: { resourceId: 3, eventType: 'release_denied', reason: 'in_use', origin: 'reader', at: 'x' },
      },
    ]);
  });
});
