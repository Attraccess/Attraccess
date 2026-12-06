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
  it('publishes every change of the derived state, with its time, and silence alone changes it', () => {
    const health = tracker();
    const established = health.update(
      { connectionState: 'connected', subscriptionActive: true, maxIntervalSec: 60 },
      'subscription_established',
    );
    expect(established).toMatchObject({ state: 'reachable', stateSince: now.toISOString(), fault: null });
    advance(90_000);
    expect(health.refresh()).toBeNull();
    advance(1);
    expect(health.refresh()).toMatchObject({ state: 'stale', stateSince: now.toISOString() });
    expect(health.refresh()).toBeNull();
    // A sign of life is published at once when it changes the state, however short the gap.
    advance(1);
    expect(health.alive()).toMatchObject({ state: 'reachable' });
  });

  it('publishes a state change first seen by a read with the next sweep', () => {
    const health = tracker();
    health.update({ connectionState: 'connected', subscriptionActive: true, maxIntervalSec: 60 }, 'connected');
    advance(90_001);
    expect(health.current()).toMatchObject({ state: 'stale' });
    expect(health.refresh()).toMatchObject({ state: 'stale' });
  });

  it('turns a sleeping device unreachable on a missed check-in, and back on the next one', () => {
    const health = tracker();
    health.update({ connectionState: 'connected', subscriptionActive: true, maxIntervalSec: 600 }, 'connected');
    expect(health.update({ connectionState: 'disconnected', intermittent: true }, 'disconnected')).toMatchObject({
      state: 'sleeping',
    });
    expect(health.mark('check_in_missed')).toMatchObject({ state: 'unreachable', reason: 'check_in_missed' });
    expect(health.alive('checked_in')).toMatchObject({ state: 'sleeping', reason: 'checked_in' });
  });

  it('stays faulted until the fault clears and carries the device facts', () => {
    const device = { uniqueId: 'u', nodeLabel: null, vendorName: null, productName: null, serialNumber: null };
    const health = new NodeHealthTracker(
      () => '1',
      '5',
      clock,
      () => device,
    );
    const faulted = health.setFault('lock_jammed');
    expect(nodeHealthSchema.parse(faulted)).toMatchObject({ state: 'faulted', fault: 'lock_jammed', device });
    expect(health.setFault('lock_jammed')).toBeNull();
    expect(health.setFault(null)).toMatchObject({ state: 'unknown', fault: null });
  });
});
