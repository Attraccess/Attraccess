import type { IcdFacts } from '@attraccess/matter-contract';
import { DEFAULT_SILENCE_WINDOW_MS, deriveHealth, healthTransition, silenceWindowMs, type HealthFacts } from './health';

const T0 = Date.parse('2026-12-01T12:00:00.000Z');
const at = (ms: number) => new Date(T0 + ms).toISOString();
const icd = (facts: Partial<IcdFacts>): IcdFacts => ({
  operatingMode: null,
  idleModeDurationSec: null,
  activeModeDurationMs: null,
  checkInRegistered: false,
  sessionIdleIntervalMs: null,
  sessionActiveIntervalMs: null,
  ...facts,
});
const facts = (report: Partial<NonNullable<HealthFacts['report']>> | null, extra: Partial<HealthFacts> = {}) => ({
  lifecycleState: 'claimed' as const,
  sidecarConnected: true,
  report:
    report === null
      ? null
      : {
          connectionState: 'connected' as const,
          subscriptionActive: true,
          maxIntervalSec: 60,
          intermittent: false,
          icd: null,
          ...report,
        },
  lastContactAt: at(0),
  faultCode: null,
  ...extra,
});

describe('node health', () => {
  describe('the silence window', () => {
    it('follows the negotiated max interval plus a grace of half of it, at least 30 seconds', () => {
      // A mains device on WiFi: one minute between reports.
      expect(silenceWindowMs(facts({ maxIntervalSec: 60 }).report)).toBe(60_000 + 30_000);
      // A battery device: ten minutes.
      expect(silenceWindowMs(facts({ maxIntervalSec: 600 }).report)).toBe(600_000 + 300_000);
      expect(silenceWindowMs(facts({ maxIntervalSec: 10 }).report)).toBe(10_000 + 30_000);
    });

    it('takes the longer ICD idle duration (LIT) or session idle interval (SIT) when that is longer', () => {
      const lit = facts({
        maxIntervalSec: 60,
        intermittent: true,
        icd: icd({ operatingMode: 'lit', idleModeDurationSec: 3600 }),
      });
      expect(silenceWindowMs(lit.report)).toBe(3_600_000 + 1_800_000);
      const sit = facts({
        maxIntervalSec: 1,
        intermittent: true,
        icd: icd({ operatingMode: 'sit', sessionIdleIntervalMs: 120_000 }),
      });
      expect(silenceWindowMs(sit.report)).toBe(120_000 + 60_000);
    });

    it('uses the default only while nothing about the node is known', () => {
      expect(silenceWindowMs(null)).toBe(DEFAULT_SILENCE_WINDOW_MS);
      // A LIT device that backs off its check-ins up to two hours keeps that whole time, plus grace.
      const backingOff = facts({
        maxIntervalSec: null,
        icd: icd({ operatingMode: 'lit', idleModeDurationSec: 3600, maximumCheckInBackoffSec: 7200 }),
      }).report;
      expect(silenceWindowMs(backingOff)).toBe(7_200_000 + 3_600_000);
      expect(silenceWindowMs(facts({ maxIntervalSec: null }).report)).toBe(DEFAULT_SILENCE_WINDOW_MS);
    });
  });

  describe('derived state', () => {
    it('is reachable up to the window boundary and stale one millisecond after it', () => {
      const f = facts({ maxIntervalSec: 60 });
      expect(deriveHealth(f, T0 + 90_000)).toBe('reachable');
      expect(deriveHealth(f, T0 + 90_001)).toBe('stale');
    });

    it('tells a sleeping ICD inside its idle window apart from an unreachable one', () => {
      const lit = (overrides: Partial<HealthFacts> = {}) =>
        facts(
          {
            connectionState: 'disconnected',
            subscriptionActive: false,
            intermittent: true,
            icd: icd({ operatingMode: 'lit', idleModeDurationSec: 3600, checkInRegistered: true }),
          },
          overrides,
        );
      expect(deriveHealth(lit(), T0 + 3_600_000)).toBe('sleeping');
      expect(deriveHealth(lit(), T0 + 5_400_001)).toBe('unreachable');
      // A battery device that is not an ICD still sleeps within its negotiated interval.
      const battery = facts({
        connectionState: 'reconnecting',
        subscriptionActive: false,
        intermittent: true,
        maxIntervalSec: 600,
      });
      expect(deriveHealth(battery, T0 + 600_000)).toBe('sleeping');
    });

    describe('boundaries of the expected silence, just inside and just past it', () => {
      const asleep = (report: Partial<NonNullable<HealthFacts['report']>>) =>
        facts({ connectionState: 'disconnected', subscriptionActive: false, intermittent: true, ...report });

      it('a battery device (negotiated 600 s): sleeping until 900 s, unreachable after', () => {
        const battery = asleep({ maxIntervalSec: 600 });
        expect(deriveHealth(battery, T0 + 900_000)).toBe('sleeping');
        expect(deriveHealth(battery, T0 + 900_001)).toBe('unreachable');
      });

      it('a SIT ICD (session idle 120 s): sleeping until 180 s, unreachable after', () => {
        const sit = asleep({ maxIntervalSec: 1, icd: icd({ operatingMode: 'sit', sessionIdleIntervalMs: 120_000 }) });
        expect(deriveHealth(sit, T0 + 180_000)).toBe('sleeping');
        expect(deriveHealth(sit, T0 + 180_001)).toBe('unreachable');
      });

      it('a LIT ICD (idle 3600 s): sleeping until 5400 s, unreachable after', () => {
        const lit = asleep({ icd: icd({ operatingMode: 'lit', idleModeDurationSec: 3600, checkInRegistered: true }) });
        expect(deriveHealth(lit, T0 + 5_400_000)).toBe('sleeping');
        expect(deriveHealth(lit, T0 + 5_400_001)).toBe('unreachable');
      });

      it('a LIT ICD backing off its check-ins (7200 s): sleeping until 10800 s, unreachable after', () => {
        const lit = asleep({
          maxIntervalSec: null,
          icd: icd({ operatingMode: 'lit', idleModeDurationSec: 3600, maximumCheckInBackoffSec: 7200 }),
        });
        expect(deriveHealth(lit, T0 + 10_800_000)).toBe('sleeping');
        expect(deriveHealth(lit, T0 + 10_800_001)).toBe('unreachable');
      });

      it('a mains device that is connected: reachable until 90 s, stale after', () => {
        expect(deriveHealth(facts({ maxIntervalSec: 60 }), T0 + 90_000)).toBe('reachable');
        expect(deriveHealth(facts({ maxIntervalSec: 60 }), T0 + 90_001)).toBe('stale');
      });
    });

    it('stays reachable while a (re)subscription is in progress inside the window, unreachable after it', () => {
      // A resubscribe (sidecar restart, another device commissioned) or a node that was just commissioned: no loss yet.
      const reconnecting = facts({ connectionState: 'reconnecting', subscriptionActive: false });
      expect(deriveHealth(reconnecting, T0 + 10_000)).toBe('reachable');
      expect(deriveHealth(reconnecting, T0 + 90_001)).toBe('unreachable');
      const establishing = facts({ connectionState: 'connected', subscriptionActive: false, maxIntervalSec: null });
      expect(deriveHealth(establishing, T0 + 10_000)).toBe('reachable');
      const disconnected = facts({ connectionState: 'disconnected', subscriptionActive: false });
      expect(deriveHealth(disconnected, T0 + 10_000)).toBe('reachable');
      expect(deriveHealth(disconnected, T0 + 90_001)).toBe('unreachable');
    });

    it('is unreachable at once after an explicit loss: a missed check-in or the node leaving', () => {
      const lost = (reason: 'check_in_missed' | 'peer_left') =>
        facts({ connectionState: 'reconnecting', subscriptionActive: false }, { reason });
      expect(deriveHealth(lost('check_in_missed'), T0 + 1_000)).toBe('unreachable');
      expect(deriveHealth(lost('peer_left'), T0 + 1_000)).toBe('unreachable');
    });

    it('is unreachable after a missed check-in even for an ICD inside its idle window: sleep is not a loss', () => {
      const lit = facts(
        {
          connectionState: 'disconnected',
          subscriptionActive: false,
          intermittent: true,
          icd: icd({ operatingMode: 'lit', idleModeDurationSec: 3600, checkInRegistered: true }),
        },
        { reason: 'check_in_missed' },
      );
      expect(deriveHealth(lit, T0 + 1_000)).toBe('unreachable');
      expect(deriveHealth({ ...lit, reason: 'checked_in' }, T0 + 1_000)).toBe('sleeping');
    });

    it('is unknown without the sidecar or a report, detached for a detached node, faulted with an active fault', () => {
      expect(deriveHealth(facts({}, { sidecarConnected: false }), T0)).toBe('unknown');
      expect(deriveHealth(facts(null), T0)).toBe('unknown');
      expect(deriveHealth(facts({}, { lifecycleState: 'detached' }), T0)).toBe('detached');
      expect(deriveHealth(facts({}, { faultCode: 'lock_jammed' }), T0)).toBe('faulted');
    });
  });

  it('audits only the unreachable, faulted and recovered edges', () => {
    expect(healthTransition('reachable', 'unreachable')).toBe('unreachable');
    expect(healthTransition('reachable', 'faulted')).toBe('faulted');
    expect(healthTransition('unreachable', 'reachable')).toBe('recovered');
    expect(healthTransition('stale', 'reachable')).toBe('recovered');
    expect(healthTransition('faulted', 'reachable')).toBe('recovered');
    // Sleep, a reconnect and the plugin's own disconnect are expected, never history.
    expect(healthTransition('reachable', 'sleeping')).toBeNull();
    expect(healthTransition('sleeping', 'reachable')).toBeNull();
    expect(healthTransition('reachable', 'stale')).toBeNull();
    expect(healthTransition('unknown', 'reachable')).toBeNull();
    expect(healthTransition(null, 'reachable')).toBeNull();
    expect(healthTransition('unreachable', 'unreachable')).toBeNull();
    // Judged against the last known state: unknown in between (a sidecar outage) is never an edge of its own.
    expect(healthTransition('unreachable', 'unknown')).toBeNull();
    expect(healthTransition('faulted', 'faulted')).toBeNull();
  });
});
