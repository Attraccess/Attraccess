// Observing a device when the stream is not a steady one: a start without the sidecar, an outage, reports out of order
// or too many of them.
import { SidecarRequestError } from '../client/errors';
import { ACTIVE_POWER, bridge, CLUSTERS, doorLock, meterPlug, observe, streamOf } from '../testing/devices.test-utils';
import { createMatterHarness, FABRIC_ID, waitFor, type MatterHarness } from '../testing/matter-harness.test-utils';
import { MAX_WAITING_ITEMS } from './device-watch.service';

const POWER = ['1', 'electricalPower.activePower'] as const;

describe('observing a device with gaps', () => {
  let h: MatterHarness;
  let stream: ReturnType<typeof streamOf>;

  const at = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();
  const setPower = (watts: number) =>
    h.fake.attributes.set('12', [
      { endpointId: 1, clusterId: CLUSTERS.power, attributeId: ACTIVE_POWER, value: (watts * 1000) as never },
    ]);
  /** Holds back the answers about a device until the returned function is called. */
  const holdReads = () => {
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (answer = resolve));
    h.fake.handlers['fabric.get'] = async () => {
      await held;
      return { state: 'initialized', fabricId: FABRIC_ID, rootCertFingerprint: null };
    };
    return () => {
      delete h.fake.handlers['fabric.get'];
      answer();
    };
  };

  beforeEach(() => {
    h = createMatterHarness();
    stream = streamOf(h);
    h.fake.nodes = [meterPlug(), doorLock()];
    setPower(10);
  });
  afterEach(() => h.close());

  it('says at once that nothing is heard, and reads the device once the sidecar connects', async () => {
    h.fake.setState('degraded');
    const seen = observe(h, '12');
    expect(seen.said).toEqual([
      { kind: 'health', health: { state: 'unknown', reason: 'sidecar_disconnected', since: null } },
      { kind: 'interrupted', reason: 'sidecar_disconnected' },
    ]);
    h.fake.setState('connected');
    await seen.settled();
    expect(seen.changes(...POWER)).toEqual([[10, 'snapshot']]);
  });

  it.each([
    ['failed', 'storage_detached'],
    ['owned_elsewhere', 'other_instance'],
    ['insecure_transport', 'insecure_transport'],
  ] as const)('is interrupted while the storage is %s, and reads again when Matter runs', async (state, reason) => {
    const seen = observe(h, '12');
    await seen.settled();
    h.setStorage(state);
    setPower(700);
    h.setStorage('attached');
    await seen.settled(2);
    expect(seen.of('interrupted')).toEqual([{ kind: 'interrupted', reason }]);
    expect(seen.changes(...POWER)).toEqual([
      [10, 'snapshot'],
      [700, 'snapshot'],
    ]);
  });

  it('says nothing between an interruption and the next snapshot, and loses no event', async () => {
    const seen = observe(h, '30');
    await seen.settled();
    h.setStorage('attaching');
    await stream.lockEvent(0, { alarmCode: 0 });
    await stream.state('30', 1, CLUSTERS.lock, 0, 1);
    expect(seen.kinds().at(-1)).toBe('interrupted');
    h.setStorage('attached');
    await seen.settled(2);
    expect(seen.of('event')).toHaveLength(1);
    expect(seen.kinds().indexOf('event')).toBeGreaterThan(seen.kinds().lastIndexOf('snapshot'));
  });

  it('never takes an answer from before an interruption for the device as it is now', async () => {
    const answer = holdReads();
    const seen = observe(h, '12');
    await stream.settle();
    h.setStorage('detached');
    answer();
    await stream.settle();
    expect(seen.kinds()).toEqual(['health', 'interrupted']);
    h.setStorage('attached');
    await seen.settled();
    expect(seen.of('snapshot')).toHaveLength(1);
  });

  it.each([
    ['the stream lost its place', () => h.fake.loseStream()],
    ['the ingestion dropped reports', () => h.bus.reportsWereLost()],
  ])('reads the device again when %s', async (_, lose) => {
    const seen = observe(h, '12');
    await seen.settled();
    setPower(700);
    lose();
    await seen.settled(2);
    expect(seen.of('interrupted')).toEqual([{ kind: 'interrupted', reason: 'reports_lost' }]);
    expect(seen.changes(...POWER).at(-1)).toEqual([700, 'snapshot']);
  });

  it('still says a report that arrived while the device was read, after the value before it', async () => {
    const seen = observe(h, '12');
    await seen.settled();
    const answer = holdReads();
    setPower(700);
    h.fake.loseStream();
    // Observed after the read's answer however slow the runner is; the read is answered with the time it is given.
    await stream.watts(700, { observedAt: at(60_000) });
    answer();
    await seen.settled(2);
    expect(seen.changes(...POWER)).toEqual([
      [10, 'snapshot'],
      [10, 'snapshot'],
      [700, 'live'],
    ]);
    expect(seen.kinds().at(-1)).toBe('settled');
  });

  it('keeps what was read over an older report that arrives meanwhile', async () => {
    const seen = observe(h, '12');
    await seen.settled();
    const answer = holdReads();
    setPower(500);
    h.fake.loseStream();
    await stream.watts(20, { observedAt: at(-1) });
    answer();
    await seen.settled(2);
    expect(seen.changes(...POWER).at(-1)).toEqual([500, 'snapshot']);
  });

  it('reads again at once when Matter runs while a read that came too early still fails', async () => {
    const seen = observe(h, '12');
    await seen.settled();
    let fail: () => void = () => undefined;
    h.fake.handlers['fabric.get'] = () =>
      new Promise(
        (_resolve, reject) =>
          (fail = () => reject(new SidecarRequestError('Paused.', { code: 'storage_unavailable' }))),
      );
    h.fake.loseStream();
    h.setStorage('detached');
    h.setStorage('attached');
    delete h.fake.handlers['fabric.get'];
    fail();
    await waitFor(() => seen.of('settled').length === 2, 1_000);
  });

  it('asks again later when nobody could say, without giving up what is known', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    const run = createMatterHarness();
    try {
      run.fake.nodes = [meterPlug()];
      run.fake.handlers['inventory.get'] = () => {
        throw new SidecarRequestError('Busy.', { code: 'busy' });
      };
      const seen = observe(run, '12');
      await jest.advanceTimersByTimeAsync(100);
      expect(seen.said).toEqual([]);
      delete run.fake.handlers['inventory.get'];
      await jest.advanceTimersByTimeAsync(5_000);
      expect(seen.kinds()).toEqual(['snapshot', 'settled']);
    } finally {
      jest.useRealTimers();
      await run.close();
    }
  });

  it('notices within seconds that a bridge dropped a part', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    const run = createMatterHarness();
    try {
      const whole = bridge();
      run.fake.nodes = [whole];
      const value = (endpointId: number) => ({
        endpointId,
        clusterId: CLUSTERS.contact,
        attributeId: 0,
        value: true as never,
      });
      run.fake.attributes.set('20', [value(3), value(4)]);
      const seen = observe(run, '20');
      await jest.advanceTimersByTimeAsync(6_000);
      const before = seen.of('device').length;
      run.fake.nodes = [{ ...whole, endpoints: whole.endpoints.filter(({ endpointId }) => endpointId !== 4) }];
      run.fake.attributes.set('20', [value(3)]);
      await jest.advanceTimersByTimeAsync(6_000);
      expect(seen.of('device').length).toBeGreaterThan(before);
      expect(
        seen
          .of('device')
          .at(-1)
          ?.device?.parts.map(({ key }) => key),
      ).toEqual(['0', '3']);
    } finally {
      jest.useRealTimers();
      await run.close();
    }
  });

  it('reads the values again when too many wait, and loses no event', async () => {
    const seen = observe(h, '30');
    await seen.settled();
    const answer = holdReads();
    h.fake.loseStream();
    const reads = h.fake.sent('nodes.state.get').length;
    const report = { fabricId: FABRIC_ID, nodeId: '30', endpointId: 1, clusterId: CLUSTERS.lock, attributeId: 0 };
    for (let i = 0; i <= MAX_WAITING_ITEMS; i += 1) {
      h.bus.stateReport({ ...report, value: 1, observedAt: at(5), source: 'subscription_report' });
    }
    await stream.lockEvent(0, { alarmCode: 0 });
    answer();
    await seen.settled(2);
    expect(h.fake.sent('nodes.state.get').length).toBe(reads + 2);
    expect(seen.of('event')).toHaveLength(1);
  });

  it('takes the last change of a lock whose own clock is behind as seen', async () => {
    const seen = observe(h, '30');
    await seen.settled();
    await stream.lockEvent(2, { lockOperationType: 1, operationSource: 3 }, { deviceTimestamp: at(-3_600_000) });
    expect(seen.changes('1', 'doorLock.lastChange').at(-1)?.[1]).toBe('live');
  });
});
