import { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { ReleaseOutcome } from '@attraccess/application-models';
import { LiveTopicsService } from '../../live-updates/live-topics.service';
import { ResourceReleaseDecisionEvent } from '../release-decisions/release-decision.event';
import { ReleaseDeniedLiveService } from './release-denied-live.service';
import { ReleaseDeniedLiveTopicsProvider } from './release-denied-live-topics.provider';

const AT = new Date('2026-12-12T10:00:00.000Z');
const denial = (userId: number | null, origin = 'reader') =>
  new ResourceReleaseDecisionEvent({
    resourceId: 4,
    outcome: ReleaseOutcome.DENIED,
    reason: 'no_introduction',
    userId,
    origin,
    at: AT,
  } as never);

function listen(live: ReleaseDeniedLiveService, userId: number) {
  const provider = new ReleaseDeniedLiveTopicsProvider(new LiveTopicsService(), live);
  const received: object[] = [];
  const user = { id: userId } as unknown as AuthenticatedUser;
  void provider.source({ topic: 'release-denied' }, user).subscribe((e) => received.push(e.data));
  return received;
}

describe('release-denied live topic', () => {
  it('is a user-scope topic', () => {
    const provider = new ReleaseDeniedLiveTopicsProvider({} as never, {} as never);
    expect(provider.topics).toEqual([{ topic: 'release-denied', scope: 'user' }]);
  });

  it('delivers a denial to its owner only, whoever else listens', () => {
    const live = new ReleaseDeniedLiveService();
    const owner = listen(live, 9);
    const other = listen(live, 10);
    const admin = listen(live, 1);
    live.onDecision(denial(9));
    expect(owner).toEqual([
      { resourceId: 4, eventType: 'release_denied', reason: 'no_introduction', origin: 'reader', at: AT.toISOString() },
    ]);
    expect(other).toEqual([]);
    expect(admin).toEqual([]);
  });

  it('delivers an unowned card to nobody', () => {
    const live = new ReleaseDeniedLiveService();
    const everyone = [listen(live, 9), listen(live, 10)];
    live.onDecision(denial(null));
    expect(everyone).toEqual([[], []]);
  });

  it('delivers a denial that another instance decided to its owner only', () => {
    const handlers = new Map<string, (payload: unknown) => void>();
    const cluster = { enabled: true, bus: { on: (t: string, h: never) => handlers.set(t, h), broadcast: jest.fn() } };
    const live = new ReleaseDeniedLiveService(cluster as never);
    const owner = listen(live, 9);
    const other = listen(live, 10);
    handlers.get('live:release-denied')?.({
      ownerUserId: 9,
      event: { resourceId: 4, eventType: 'release_denied', reason: null, origin: 'reader', at: 'x' },
    });
    expect(owner).toHaveLength(1);
    expect(other).toEqual([]);
  });
});
