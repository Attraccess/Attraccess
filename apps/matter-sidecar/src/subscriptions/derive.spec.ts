import type { IcdFacts } from '@attraccess/matter-contract';
import { DEFAULT_SILENCE_WINDOW_MS, deriveHealth, silenceWindowMs, type HealthDerivationFacts } from './derive';

const T0 = Date.parse('2026-12-01T12:00:00.000Z');
const icd = (facts: Partial<IcdFacts>): IcdFacts => ({
  operatingMode: null,
  idleModeDurationSec: null,
  activeModeDurationMs: null,
  checkInRegistered: false,
  sessionIdleIntervalMs: null,
  sessionActiveIntervalMs: null,
  ...facts,
});
const facts = (extra: Partial<HealthDerivationFacts> = {}): HealthDerivationFacts => ({
  connectionState: 'connected',
  maxIntervalSec: 60,
  intermittent: false,
  icd: null,
  lastAliveAt: new Date(T0),
  observedSince: new Date(T0),
  fault: null,
  reason: 'connected',
  ...extra,
});
const asleep = (extra: Partial<HealthDerivationFacts>) =>
  facts({ connectionState: 'disconnected', intermittent: true, reason: 'disconnected', ...extra });
const lit = (extra: Partial<HealthDerivationFacts> = {}) =>
  asleep({ icd: icd({ operatingMode: 'lit', idleModeDurationSec: 3600, checkInRegistered: true }), ...extra });

describe('derived node health', () => {
  describe('the silence window', () => {
    it('follows the negotiated max interval plus a grace of half of it, at least 30 seconds', () => {
      // A mains device on WiFi: one minute between reports.
      expect(silenceWindowMs(facts({ maxIntervalSec: 60 }))).toBe(60_000 + 30_000);
      // A battery device: ten minutes.
      expect(silenceWindowMs(facts({ maxIntervalSec: 600 }))).toBe(600_000 + 300_000);
      expect(silenceWindowMs(facts({ maxIntervalSec: 10 }))).toBe(10_000 + 30_000);
    });

    it('takes the longer ICD idle duration (LIT) or session idle interval (SIT) when that is longer', () => {
      expect(silenceWindowMs(lit())).toBe(3_600_000 + 1_800_000);
      const sit = asleep({ maxIntervalSec: 1, icd: icd({ operatingMode: 'sit', sessionIdleIntervalMs: 120_000 }) });
      expect(silenceWindowMs(sit)).toBe(120_000 + 60_000);
    });

    it('uses the default only while nothing about the node is known', () => {
      expect(silenceWindowMs(facts({ maxIntervalSec: null }))).toBe(DEFAULT_SILENCE_WINDOW_MS);
      // A LIT device that backs off its check-ins up to two hours keeps that whole time, plus grace.
      const backingOff = lit({
        maxIntervalSec: null,
        icd: icd({ operatingMode: 'lit', idleModeDurationSec: 3600, maximumCheckInBackoffSec: 7200 }),
      });
      expect(silenceWindowMs(backingOff)).toBe(7_200_000 + 3_600_000);
    });
  });

  it.each<[string, HealthDerivationFacts, number, string, string]>([
    ['a connected mains device', facts(), 90_000, 'reachable', 'stale'],
    ['a battery device (negotiated 600 s)', asleep({ maxIntervalSec: 600 }), 900_000, 'sleeping', 'unreachable'],
    [
      'a SIT ICD (session idle 120 s)',
      asleep({ maxIntervalSec: 1, icd: icd({ operatingMode: 'sit', sessionIdleIntervalMs: 120_000 }) }),
      180_000,
      'sleeping',
      'unreachable',
    ],
    ['a LIT ICD (idle 3600 s)', lit({ maxIntervalSec: null }), 5_400_000, 'sleeping', 'unreachable'],
    [
      'a LIT ICD backing off its check-ins (7200 s)',
      lit({
        maxIntervalSec: null,
        icd: icd({ operatingMode: 'lit', idleModeDurationSec: 3600, maximumCheckInBackoffSec: 7200 }),
      }),
      10_800_000,
      'sleeping',
      'unreachable',
    ],
    [
      'a resubscribing mains device',
      facts({ connectionState: 'reconnecting', reason: 'reconnecting' }),
      90_000,
      'reachable',
      'unreachable',
    ],
    [
      'a disconnected mains device',
      facts({ connectionState: 'disconnected', reason: 'disconnected' }),
      90_000,
      'reachable',
      'unreachable',
    ],
  ])('%s keeps its state up to the window boundary', (_name, node, windowMs, inside, past) => {
    expect(deriveHealth(node, T0 + windowMs)).toBe(inside);
    expect(deriveHealth(node, T0 + windowMs + 1)).toBe(past);
  });

  it('is unreachable at once after an explicit loss, even for a device that may sleep', () => {
    for (const reason of ['check_in_missed', 'peer_left'] as const) {
      expect(deriveHealth(facts({ connectionState: 'reconnecting', reason }), T0 + 1_000)).toBe('unreachable');
      expect(deriveHealth(lit({ reason }), T0 + 1_000)).toBe('unreachable');
    }
    expect(deriveHealth(lit({ reason: 'checked_in' }), T0 + 1_000)).toBe('sleeping');
  });

  it('is unknown for a node never heard from, until the window since it is watched has passed', () => {
    const silent = asleep({ lastAliveAt: null, maxIntervalSec: null, intermittent: false });
    expect(deriveHealth(silent, T0 + DEFAULT_SILENCE_WINDOW_MS)).toBe('unknown');
    expect(deriveHealth(silent, T0 + DEFAULT_SILENCE_WINDOW_MS + 1)).toBe('unreachable');
    expect(deriveHealth({ ...silent, reason: 'peer_left' }, T0 + 1)).toBe('unreachable');
  });

  it('is faulted whatever else is known while a fault is active', () => {
    expect(deriveHealth(facts({ fault: 'lock_jammed' }), T0)).toBe('faulted');
    expect(deriveHealth(lit({ fault: 'door_jammed', reason: 'peer_left' }), T0 + 10_000_000)).toBe('faulted');
  });
});
