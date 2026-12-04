import { nodeHealthSchema } from '@attraccess/matter-contract';
import { MIN_ALIVE_REPORT_MS, NodeHealthTracker } from './health';

describe('NodeHealthTracker', () => {
  let now = new Date('2026-12-01T10:00:00.000Z');
  const clock = () => now;
  const advance = (ms: number) => {
    now = new Date(now.getTime() + ms);
  };
  const tracker = (fabricId: string | null = '1') => new NodeHealthTracker(() => fabricId, '5', clock);

  it('publishes only when a tracked fact changes, with a contract-valid report', () => {
    const health = tracker();
    const established = health.update(
      { connectionState: 'connected', subscriptionActive: true, maxIntervalSec: 60 },
      'subscription_established',
    );
    expect(nodeHealthSchema.parse(established)).toMatchObject({
      fabricId: '1',
      nodeId: '5',
      connectionState: 'connected',
      subscriptionActive: true,
      maxIntervalSec: 60,
      reason: 'subscription_established',
      lastAliveAt: now.toISOString(),
    });
    expect(health.update({ connectionState: 'connected' }, 'connected')).toBeNull();
    advance(1_000);
    expect(health.update({ subscriptionActive: false }, 'subscription_lost')).toMatchObject({
      subscriptionActive: false,
      reason: 'subscription_lost',
      changedAt: now.toISOString(),
    });
  });

  it('throttles liveness-only reports to half the negotiated interval', () => {
    const health = tracker();
    health.update({ connectionState: 'connected', subscriptionActive: true, maxIntervalSec: 600 }, 'connected');
    advance(MIN_ALIVE_REPORT_MS);
    expect(health.alive()).toBeNull();
    advance(300_000 - MIN_ALIVE_REPORT_MS);
    expect(health.alive()).toMatchObject({ reason: 'subscription_alive', lastAliveAt: now.toISOString() });
    advance(1_000);
    expect(health.alive()).toBeNull();
  });

  it('never reports liveness more often than the floor, even for short intervals', () => {
    const health = tracker();
    health.update({ connectionState: 'connected', subscriptionActive: true, maxIntervalSec: 2 }, 'connected');
    advance(5_000);
    expect(health.alive()).toBeNull();
    advance(MIN_ALIVE_REPORT_MS);
    expect(health.alive('checked_in')).toMatchObject({ reason: 'checked_in' });
  });

  it('tracks reports and the highest event number without publishing them', () => {
    const health = tracker();
    health.reported();
    health.sawEvent(7n);
    health.sawEvent(3n);
    expect(health.current()).toMatchObject({ lastReportAt: now.toISOString(), maxEventNumber: '7' });
    expect(health.mark('node_restarted')).toMatchObject({ reason: 'node_restarted' });
  });

  it('reports nothing while the sidecar has no fabric', () => {
    const health = tracker(null);
    expect(health.update({ connectionState: 'connected' }, 'connected')).toBeNull();
    expect(health.current()).toBeNull();
  });
});
