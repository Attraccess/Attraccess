import manifest from '../../../cc100-runtime/manifest.json';
import { BOUNDED_MESSAGES_CAPABILITY } from '../../../shared/capabilities';
import { CAPABILITIES } from '../../../cc100-runtime/src/runtime/identity/protocol';
import { freshness, validEnvelope } from './envelope';
import type { ValueChange } from './model';
import { WagoLiveStore } from './store';

const NOW = new Date('2026-09-05T12:00:00.000Z');
const STREAM_A = '11111111-1111-4111-8111-111111111111';
const STREAM_B = '22222222-2222-4222-8222-222222222222';
const HASH = 'a'.repeat(64);

const json = (value: unknown) => Buffer.from(JSON.stringify(value));

function setup() {
  const warn = jest.fn();
  const store = new WagoLiveStore(warn);
  const changes: ValueChange[] = [];
  store.onChange((change) => changes.push(change));
  const sequences: Record<string, number> = {};
  const send = (kind: string, body: Record<string, unknown> = {}) =>
    store.ingest(
      1,
      kind,
      json({
        streamId: STREAM_A,
        sequence: (sequences[kind] = (sequences[kind] ?? 0) + 1),
        timestamp: new Date().toISOString(),
        ...body,
      }),
    );
  const state = (body: Record<string, unknown> = {}) =>
    send('state', { connected: true, revision: 1, contentHash: HASH, outputs: {}, ...body });
  const measure = (body: Record<string, unknown> = {}) =>
    send('measurements', { channelId: 'io', value: 5, unit: 'milliwatt', kind: 'live', ...body });
  const fault = (code: string, channelId = 'io') => send('faults', { channelId, code, message: 'SECRET' });
  return { store, warn, changes, send, state, measure, fault };
}

beforeEach(() => jest.useFakeTimers().setSystemTime(NOW));
afterEach(() => jest.useRealTimers());

describe('WagoLiveStore', () => {
  it('counts a controller as back only with a newer heartbeat and answering hardware', () => {
    const { store, send, state } = setup();
    const since = NOW.getTime() - 1_000;
    expect(store.reportedSince(1, since)).toBe(false);
    send('heartbeat');
    state();
    expect(store.reportedSince(1, since)).toBe(false);
    jest.setSystemTime(NOW.getTime() + 100);
    state({ readiness: { hardwareAvailable: true } });
    expect(store.reportedSince(1, since)).toBe(true);
    expect(store.reportedSince(1, NOW.getTime())).toBe(false);
  });

  it('admits a message once, however often it is delivered', () => {
    const { store, changes } = setup();
    const message = json({
      streamId: STREAM_A,
      sequence: 1,
      timestamp: NOW.toISOString(),
      connected: true,
      revision: null,
      contentHash: null,
      outputs: { io: true },
      manualOutputChannelIds: ['io'],
    });
    expect([store.ingest(1, 'state', message), store.ingest(1, 'state', message)]).toEqual([true, false]);
    expect(changes).toEqual([{ controllerId: 1 }]);
    expect(store.read(1).state?.manualOutputChannelIds).toEqual(['io']);
  });

  it('rejects malformed and future messages before they count', () => {
    const { store, state, send } = setup();
    expect(state({ timestamp: new Date(Date.now() + 5_001).toISOString() })).toBe(false);
    expect(state({ timestamp: 'yesterday' })).toBe(false);
    expect(state({ readiness: { hardwareAvailable: 'true' } })).toBe(false);
    expect(state({ outputs: { io: 'on' } })).toBe(false);
    expect(send('acknowledgements', { id: 'x', status: 'accepted' })).toBe(false);
    expect(store.ingest(1, 'state', Buffer.from('{'))).toBe(false);
    expect(store.ingest(1, 'heartbeat', Buffer.from('[]'))).toBe(false);
    expect(store.read(1).state).toBeUndefined();
    expect(state()).toBe(true);
  });

  it('takes heartbeats as a sign of life of a stream, without inventing a state', () => {
    const { store, send, state } = setup();
    expect(send('heartbeat')).toBe(true);
    expect(store.heartbeatAt(1)).toBe(NOW.toISOString());
    expect(store.read(1).state).toBeUndefined();
    // The state of the same boot may be a moment older than its heartbeat.
    expect(state({ timestamp: new Date(Date.now() - 100).toISOString() })).toBe(true);
    expect(send('heartbeat', { sequence: 1 })).toBe(false);
    // A restart needs something that is not stale already; the old boot is retired then.
    const stale = new Date(Date.now() - 90_001).toISOString();
    expect(send('heartbeat', { streamId: STREAM_B, timestamp: stale, sequence: 1 })).toBe(false);
    jest.advanceTimersByTime(10);
    expect(send('heartbeat', { streamId: STREAM_B, sequence: 1 })).toBe(true);
    expect(send('heartbeat', { sequence: 100 })).toBe(false);
  });

  it('keeps legacy heartbeats in order and counts them from when they arrive', () => {
    const { store } = setup();
    expect(store.ingest(1, 'heartbeat', json({ sequence: 100 }))).toBe(true);
    jest.advanceTimersByTime(10_000);
    expect(store.ingest(1, 'heartbeat', json({ sequence: 99 }))).toBe(false);
    expect(store.heartbeatAt(1)).toBe(NOW.toISOString());
    expect(store.read(1).legacyHeartbeatSequence).toBe(100);
    expect(store.ingest(1, 'heartbeat', json({}))).toBe(true);
    expect(store.heartbeatAt(1)).toBe(new Date().toISOString());
  });

  it('is gone with the last will of the newest connection, until a newer one is heard', () => {
    const { store, send } = setup();
    const will = (connection: number, streamId = STREAM_A) =>
      store.ingest(1, 'last-will', json({ streamId, connection }));
    expect(will(1)).toBe(false);
    send('heartbeat', { connection: 1 });
    expect(will(1, STREAM_B)).toBe(false);
    expect(will(1)).toBe(true);
    expect(store.connectionLost(1)).toBe(true);
    send('heartbeat', { connection: 2 });
    expect(store.connectionLost(1)).toBe(false);
    expect(will(1)).toBe(false);
  });

  it('does not count measurements from before a reconnect or another revision', () => {
    const { store, state, measure } = setup();
    state();
    const before = new Date().toISOString();
    measure();
    jest.advanceTimersByTime(10);
    state({ revision: 2 });
    expect(store.read(1).measurements.get('io')?.invalidated).toBe(true);
    measure({ timestamp: before });
    expect(store.read(1).measurements.get('io')?.invalidated).toBe(true);
    measure();
    expect(store.read(1).measurements.get('io')?.invalidated).toBe(false);
  });

  it.each(['measurement_read_failed', 'modbus_read_failed', 'modbus_rtu_quarantined'])(
    'clears a %s fault with a newer measurement',
    (code) => {
      const { store, state, measure, fault } = setup();
      state();
      fault(code);
      measure();
      expect(store.faults(1)).toHaveLength(1);
      jest.advanceTimersByTime(1);
      measure();
      expect(store.faults(1)).toEqual([]);
    },
  );

  it('clears read faults with a state, keeps other faults 15 minutes and hides unknown codes', () => {
    const { store, state, measure, fault } = setup();
    state();
    fault('digital_read_failed', 'input');
    fault('device_write_failed');
    fault('SECRET', 'other');
    jest.advanceTimersByTime(1);
    measure();
    state({ outputs: { io: true }, inputs: { input: false } });
    expect(store.faults(1).map(({ channelId, code }) => [channelId, code])).toEqual([
      ['io', 'device_write_failed'],
      ['other', 'runtime_fault'],
    ]);
    jest.advanceTimersByTime(15 * 60_000);
    expect(store.faults(1)).toEqual([]);
  });

  it('stops admitting anything after too many restarts', () => {
    const { store, state, warn } = setup();
    for (let index = 0; index <= 129; index++) {
      jest.advanceTimersByTime(1);
      state({ streamId: `33333333-3333-4333-8333-${index.toString().padStart(12, '0')}` });
    }
    expect(store.read(1)).toMatchObject({ trackingExhausted: true });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('exhausted'));
    jest.advanceTimersByTime(1);
    expect(state()).toBe(false);
  });

  it('forgets a controller', () => {
    const { store, state } = setup();
    state({ outputs: { io: true } });
    store.forget(1);
    expect(store.read(1).outputs.size).toBe(0);
  });

  describe('dropped messages', () => {
    const counts = { oversized: 2, overload: 5 };
    const heartbeat = (body: Record<string, unknown>) => {
      const { store, send } = setup();
      send('heartbeat', { capabilities: [BOUNDED_MESSAGES_CAPABILITY], ...body });
      return { store, send };
    };

    it('reads the counters of a runtime that advertises bounded messages, until it stops reporting them', () => {
      const { store, send } = heartbeat({ dropCounts: { ...counts, extra: 1 } });
      expect(store.read(1).dropCounts).toEqual(counts);
      send('heartbeat', { capabilities: [BOUNDED_MESSAGES_CAPABILITY] });
      expect(store.read(1).dropCounts).toBeUndefined();
    });

    it.each([
      { capabilities: [], dropCounts: counts },
      { dropCounts: { oversized: -1, overload: 0 } },
      { dropCounts: { oversized: 1.5, overload: 0 } },
      { dropCounts: { oversized: 1 } },
      { dropCounts: null },
    ])('ignores %o', (body) => {
      expect(heartbeat(body).store.read(1).dropCounts).toBeUndefined();
    });

    it('keeps the same runtime capability list in the manifest and the code', () => {
      expect(manifest.capabilities).toEqual(CAPABILITIES);
    });
  });
});

describe('controller source times', () => {
  it('distinguishes missing, invalid, stale and future ones', () => {
    const now = Date.now();
    expect(freshness(null, now)).toBe('missing');
    expect(freshness('2026-13-01T00:00:00Z', now)).toBe('invalid');
    expect(freshness(new Date(now - 90_001).toISOString(), now)).toBe('stale');
    expect(freshness(new Date(now + 5_001).toISOString(), now)).toBe('future');
    expect(freshness('2026-09-05T14:00:00+02:00', now)).toBe('fresh');
  });

  it.each([
    [{ sequence: 0 }, false],
    [{ streamId: 'boot' }, false],
    [{}, true],
  ])('admits an envelope with %o: %s', (change, valid) => {
    const envelope = { timestamp: NOW.toISOString(), streamId: STREAM_A, sequence: 1, ...change };
    expect(validEnvelope(envelope, Date.now())).toBe(valid);
  });
});
