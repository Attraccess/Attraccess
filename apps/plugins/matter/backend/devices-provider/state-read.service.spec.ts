// Reading a value from the device itself: what it answers now, with what it reported before only as the last known value.
import { SidecarRequestError, SidecarTimeoutError, SidecarUnavailableError } from '../client/errors';
import { ACTIVE_POWER, CLUSTERS, doorLock, ENERGY_IMPORTED, meterPlug } from '../testing/devices.test-utils';
import { createMatterHarness, FABRIC_ID, health, type MatterHarness } from '../testing/matter-harness.test-utils';

type ReadBody = { endpointId: number; attributes: { clusterId: number; attributeId: number }[] };

const ENERGY = { deviceId: '12', part: '1', state: 'electricalEnergy.importedCumulative', timeoutMs: 5_000 };
const POWER = { ...ENERGY, state: 'electricalPower.activePower' };
const OLD = '2026-10-01T10:00:00.000Z';

describe('reading a value from a Matter device', () => {
  let h: MatterHarness;
  /** What the device answers, by `<cluster>.<attribute>`. */
  let device: Record<string, unknown>;

  beforeEach(() => {
    h = createMatterHarness();
    h.fake.nodes = [meterPlug(), doorLock()];
    h.fake.attributes.set('12', [
      {
        endpointId: 1,
        clusterId: CLUSTERS.energy,
        attributeId: ENERGY_IMPORTED,
        value: { energy: 1_000_000 } as never,
      },
      { endpointId: 1, clusterId: CLUSTERS.power, attributeId: ACTIVE_POWER, value: 5_000 as never },
    ]);
    h.fake.health.set('12', health('12', { lastReportAt: OLD }));
    device = {
      [`${CLUSTERS.energy}.${ENERGY_IMPORTED}`]: { energy: 12_345_678 },
      [`${CLUSTERS.power}.${ACTIVE_POWER}`]: 42_000,
    };
    h.fake.handlers['attributes.read'] = (options) => {
      const { endpointId, attributes } = options.body as unknown as ReadBody;
      return {
        fabricId: FABRIC_ID,
        nodeId: options.params?.nodeId,
        endpointId,
        observedAt: new Date().toISOString(),
        values: attributes.flatMap((address) => {
          const value = device[`${address.clusterId}.${address.attributeId}`];
          return value === undefined ? [] : [{ ...address, value }];
        }),
        errors: [],
      };
    };
  });
  afterEach(() => h.close());

  it('reads the chosen value from the device, in the unit shown and with clean decimals', async () => {
    const before = new Date().toISOString();
    const result = await h.provider.read(ENERGY);
    expect(result).toEqual({
      available: true,
      value: 12.345678,
      unit: 'kWh',
      observedAt: expect.any(String),
      freshness: 'fresh',
      quality: 'good',
      reason: null,
      lastKnown: null,
    });
    expect((result.observedAt as string) >= before).toBe(true);
    const [sent] = h.fake.sent('attributes.read');
    expect((sent.body as unknown as ReadBody).attributes).toEqual([
      { clusterId: CLUSTERS.energy, attributeId: ENERGY_IMPORTED },
    ]);
  });

  it.each([
    [
      'the device does not answer in time',
      'timeout',
      () => {
        throw new SidecarTimeoutError('late');
      },
    ],
    [
      'the device cannot be reached',
      'device_unreachable',
      () => {
        throw new SidecarRequestError('no session', { code: 'device_unreachable' });
      },
    ],
    [
      'the sidecar is gone',
      'provider_unavailable',
      () => {
        throw new SidecarUnavailableError('gone');
      },
    ],
  ])('is unavailable when %s, and keeps the old value apart', async (_, reason, answer) => {
    h.fake.handlers['attributes.read'] = answer;
    const result = await h.provider.read(ENERGY);
    expect(result).toMatchObject({ available: false, value: null, unit: 'kWh' });
    expect(result.reason).toBe(reason);
    expect(result.lastKnown).toEqual({ value: 1, observedAt: OLD });
  });

  it('is unavailable without a value when the whole sidecar cannot be asked', async () => {
    h.fake.setState('degraded');
    expect(await h.provider.read(ENERGY)).toMatchObject({
      available: false,
      value: null,
      reason: 'provider_unavailable',
    });
  });

  it('never makes up a number from an empty or odd answer', async () => {
    const key = `${CLUSTERS.energy}.${ENERGY_IMPORTED}`;
    for (const [answer, reason] of [
      [null, 'null_from_device'],
      ['odd', 'malformed'],
      [undefined, 'not_reported'],
    ]) {
      device[key as string] = answer;
      expect(await h.provider.read(ENERGY)).toMatchObject({ available: false, value: null, reason });
    }
  });

  it('answers every one of many reads at once, each with a value read after it asked', async () => {
    const answer = h.fake.handlers['attributes.read'];
    let running = 0;
    let most = 0;
    h.fake.handlers['attributes.read'] = async (options) => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 10));
      running -= 1;
      return answer(options);
    };
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, index) => h.provider.read(index % 2 ? ENERGY : POWER)),
    );
    expect(results.every(({ available }) => available)).toBe(true);
    expect(new Set(results.map(({ value }) => value))).toEqual(new Set([42, 12.345678]));
    // One at a time per part; what is asked meanwhile goes out together.
    expect(most).toBe(1);
    expect(h.fake.sent('attributes.read').length).toBeLessThan(20);
  });

  describe('with several parts', () => {
    const parts = (count: number) => Array.from({ length: count }, (_, index) => index + 1);
    const readAll = (endpointIds: number[]) =>
      Promise.all(endpointIds.map((endpointId) => h.provider.read({ ...POWER, part: String(endpointId) })));

    beforeEach(() => {
      const [root, socket] = meterPlug().endpoints;
      h.fake.nodes = [{ ...meterPlug(), endpoints: [root, ...parts(6).map((id) => ({ ...socket, endpointId: id }))] }];
      h.fake.handlers['attributes.read'] = async ({ params, body }) => {
        const { endpointId, attributes } = body as unknown as ReadBody;
        await new Promise((resolve) => setTimeout(resolve, endpointId === 1 ? 300 : 5));
        const values = attributes.map((address) => ({ ...address, value: endpointId * 1_000 }));
        return {
          fabricId: FABRIC_ID,
          nodeId: params?.nodeId,
          endpointId,
          observedAt: new Date().toISOString(),
          values,
          errors: [],
        };
      };
    });

    it('gives each its own value', async () => {
      expect((await readAll(parts(6))).map(({ value }) => value)).toEqual(parts(6));
    });

    it('answers the others while one part is slow', async () => {
      const slow = h.provider.read({ ...POWER, part: '1' });
      const first = await Promise.race([slow.then(() => 'slow'), readAll([2, 3, 4, 5, 6]).then(() => 'others')]);
      expect(first).toBe('others');
      expect((await slow).value).toBe(1);
    });
  });

  it('still reads for those who asked behind a read that failed', async () => {
    const answer = h.fake.handlers['attributes.read'];
    let reads = 0;
    h.fake.handlers['attributes.read'] = async (options) => {
      reads += 1;
      const failing = reads === 1;
      await new Promise((resolve) => setTimeout(resolve, 20));
      if (failing) throw new SidecarRequestError('no session', { code: 'device_unreachable' });
      return answer(options);
    };
    const first = h.provider.read(POWER);
    await new Promise((resolve) => setTimeout(resolve, 10));
    const second = h.provider.read(POWER);
    expect(await first).toMatchObject({ available: false, reason: 'device_unreachable' });
    expect(await second).toMatchObject({ available: true, value: 42 });
  });

  it('passes on no binary noise of a counter', async () => {
    device[`${CLUSTERS.energy}.${ENERGY_IMPORTED}`] = { energy: 5_907_467 };
    expect(String((await h.provider.read(ENERGY)).value)).toBe('5.907467');
  });

  it('counts looking up the device against its time', async () => {
    const limits: number[] = [];
    const answer = h.fake.handlers['attributes.read'];
    h.fake.handlers['attributes.read'] = (options) => {
      limits.push((options.body as { deadlineMs: number }).deadlineMs);
      return answer(options);
    };
    h.fake.handlers['inventory.get'] = async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
      return h.fake.nodes[0];
    };
    expect(await h.provider.read(POWER)).toMatchObject({ value: 42 });
    expect(limits[0]).toBeLessThanOrEqual(4_810);
  });

  it('gives up after its time when not even the device can be looked up', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick', 'queueMicrotask'] });
    try {
      h.fake.handlers['inventory.get'] = () => new Promise(() => undefined);
      const read = h.provider.read(POWER);
      await jest.advanceTimersByTimeAsync(5_000);
      expect(await read).toMatchObject({ available: false, value: null, reason: 'provider_unavailable' });
    } finally {
      jest.useRealTimers();
    }
  });

  it('gives up after its time although the device is still being asked', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    try {
      h.fake.handlers['attributes.read'] = () => new Promise(() => undefined);
      const result = h.provider.read(ENERGY);
      await jest.advanceTimersByTimeAsync(5_000);
      expect(await result).toMatchObject({ available: false, reason: 'timeout', value: null });
    } finally {
      jest.useRealTimers();
    }
  });

  it('has no value for what only the plugin works out, or for a part or value that is gone', async () => {
    const read = (request: Partial<typeof POWER>) => h.provider.read({ ...POWER, ...request });
    const nothing = { available: false, value: null, reason: 'not_reported' };
    expect(await read({ deviceId: '30', state: 'doorLock.condition' })).toMatchObject(nothing);
    expect(await read({ part: '9' })).toMatchObject({ ...nothing, lastKnown: null });
    expect(await read({ state: 'electricalPower.gone' })).toMatchObject({ ...nothing, lastKnown: null });
    expect(h.fake.sent('attributes.read')).toEqual([]);
  });
});
