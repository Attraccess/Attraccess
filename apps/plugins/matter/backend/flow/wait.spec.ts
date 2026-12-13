// The Matter wait for state node: continues at once, later, on a timeout, when the device is gone, and not at all once
// the plugin stops.
import { ACTIVE_POWER, bridge, CLUSTERS, doorLock, meterPlug, streamOf } from '../testing/flow-devices.test-utils';
import {
  createMatterHarness,
  endpoint,
  health,
  waitFor,
  type MatterHarness,
} from '../testing/matter-harness.test-utils';
import type { WaitOutput } from './output';
import { WAIT_CANCELLED } from './wait.service';

const ABOVE = { nodeId: '12', endpointId: 1, value: 'electricalPower.activePower', condition: 'above', limit: 100 };

describe('Matter wait for state node', () => {
  let h: MatterHarness;
  let stream: ReturnType<typeof streamOf>;
  const setPower = (watts: number) =>
    h.fake.attributes.set('12', [
      { endpointId: 1, clusterId: CLUSTERS.power, attributeId: ACTIVE_POWER, value: (watts * 1000) as never },
    ]);
  /** A wait whose result can be looked at before it has one. */
  const waiting = (config: Record<string, unknown> = ABOVE) => {
    const state: { result?: WaitOutput; error?: Error } = {};
    h.waits.wait(config).then(
      (result) => (state.result = result),
      (error: Error) => (state.error = error),
    );
    return state;
  };
  const listening = () => waitFor(() => h.watch.model('12') !== null);

  beforeEach(() => {
    h = createMatterHarness();
    h.fake.nodes = [meterPlug(), doorLock()];
    stream = streamOf(h);
    setPower(10);
  });
  afterEach(() => h.close());

  it('continues at once when the value already meets the condition', async () => {
    setPower(150);
    expect(await h.waits.wait(ABOVE)).toMatchObject({
      outcome: 'matched',
      available: true,
      value: 150,
      unit: 'W',
      capability: 'electricalPower.activePower',
      deviceName: 'Plug workshop',
    });
    expect(h.waits.running).toBe(0);
  });

  it('continues on the first report that meets it, live or read', async () => {
    const first = waiting();
    const second = waiting({ ...ABOVE, limit: 200 });
    await listening();
    await stream.watts(100);
    expect(first.result).toBeUndefined();
    await stream.watts(150);
    expect(first.result).toMatchObject({ outcome: 'matched', value: 150, source: 'subscription' });
    expect(second.result).toBeUndefined();
    await stream.watts(250, { source: 'read' });
    expect(second.result).toMatchObject({ value: 250, source: 'device_read' });
    // Nothing is left listening.
    expect(h.waits.running).toBe(0);
    expect(h.watch.model('12')).toBeNull();
  });

  it('does not take the value of a stale or unreachable device as met', async () => {
    setPower(150);
    h.fake.health.set('12', health('12', { state: 'unreachable' }));
    const wait = waiting();
    await listening();
    await stream.settle();
    expect(wait.result).toBeUndefined();
    await stream.health('12', 'reachable');
    expect(wait.result).toMatchObject({ outcome: 'matched', value: 150 });
  });

  it('times out when nothing met it, also without the sidecar the whole time', async () => {
    const result = await h.waits.wait({ ...ABOVE, timeout: 1 });
    expect(result).toMatchObject({
      outcome: 'timeout',
      available: false,
      value: null,
      reason: 'timeout',
      lastKnown: { value: 10 },
    });
    h.fake.setState('degraded');
    expect(await h.waits.wait({ ...ABOVE, timeout: 1 })).toMatchObject({
      outcome: 'timeout',
      available: false,
      lastKnown: null,
      unit: 'W',
    });
    expect(h.waits.running).toBe(0);
  });

  it('is detached at once when the device, part or value does not exist', async () => {
    for (const config of [
      { ...ABOVE, nodeId: '99' },
      { ...ABOVE, endpointId: 9 },
      { ...ABOVE, nodeId: '30', value: 'electricalPower.activePower' },
    ]) {
      expect(await h.waits.wait(config)).toMatchObject({ outcome: 'detached', available: false, value: null });
    }
  });

  it('is detached as soon as the device leaves the fabric, or the value its part', async () => {
    const value = waiting();
    await listening();
    h.fake.nodes = [{ ...meterPlug(), endpoints: [endpoint(0, [0x28]), endpoint(1, [6])] }];
    h.bus.inventoryChanged();
    await waitFor(() => value.result !== undefined);
    expect(value.result?.outcome).toBe('detached');

    h.fake.nodes = [meterPlug()];
    const device = waiting();
    await listening();
    h.fake.nodes = [];
    h.bus.inventoryChanged();
    await waitFor(() => device.result !== undefined);
    expect(device.result).toMatchObject({ outcome: 'detached', available: false });
  });

  it('is detached within seconds when a bridge drops the part, which nothing announces', async () => {
    h.close();
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick', 'queueMicrotask', 'Date'] });
    h = createMatterHarness();
    h.fake.nodes = [bridge()];
    const contact = (endpointId: number) => ({ endpointId, clusterId: CLUSTERS.contact, attributeId: 0 });
    h.fake.attributes.set(
      '20',
      [3, 4].map((endpointId) => ({ ...contact(endpointId), value: false as never })),
    );
    const wait = waiting({ nodeId: '20', endpointId: 4, value: 'contact.closed', equals: 'true' });
    const [root, window] = bridge().endpoints;
    try {
      // The device list has the sidecar ask every device something: it is looked at once, not on every round.
      for (let round = 0; round < 4; round += 1) await jest.advanceTimersByTimeAsync(5_500);
      expect(h.fake.sent('inventory.list')).toHaveLength(1);
      h.fake.nodes = [{ ...bridge(), endpoints: [root, window] }];
      h.fake.attributes.set('20', [{ ...contact(3), value: false as never }]);
      await jest.advanceTimersByTimeAsync(5_500);
    } finally {
      jest.useRealTimers();
    }
    expect(wait.result).toMatchObject({ outcome: 'detached', available: false });
  });

  it('ends with an error when the plugin stops, and leaves nothing behind', async () => {
    const wait = waiting({ ...ABOVE, timeout: 86_400 });
    await listening();
    h.waits.onModuleDestroy();
    await stream.settle();
    expect(wait.error?.message).toBe(WAIT_CANCELLED);
    expect(h.waits.running).toBe(0);
    expect(h.watch.model('12')).toBeNull();
    await expect(h.waits.wait(ABOVE)).rejects.toThrow('cancelled');
  });

  it('waits for a state and for an equal number', async () => {
    const locked = waiting({ nodeId: '30', endpointId: 1, value: 'doorLock.lockState', equals: 'locked' });
    const zero = waiting({ ...ABOVE, condition: 'equals', limit: 0 });
    await waitFor(() => h.watch.model('30') !== null && h.watch.model('12') !== null);
    await stream.state('30', 1, CLUSTERS.lock, 0, 2);
    expect(locked.result).toBeUndefined();
    await stream.state('30', 1, CLUSTERS.lock, 0, 1);
    expect(locked.result).toMatchObject({ outcome: 'matched', value: 'locked' });
    await stream.watts(null);
    expect(zero.result).toBeUndefined();
    await stream.watts(0);
    expect(zero.result).toMatchObject({ outcome: 'matched', value: 0 });
  });

  it('refuses to run without its settings', async () => {
    await expect(h.waits.wait({ ...ABOVE, limit: undefined })).rejects.toThrow('not configured');
    await expect(h.waits.wait({ ...ABOVE, timeout: 0 })).rejects.toThrow('not configured');
  });
});
