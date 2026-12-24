import type { DeviceObserver } from '@attraccess/plugins-backend-sdk';
import { controlNode } from '../persistence.test-utils';
import { controllerRow, revisionRow } from '../rows.test-utils';
import { FLOW_NODES_MAX_AGE_MS } from './controllers-directory';
import { FakeController } from './testing/fake-controller.test-fixture';
import { createWagoRig, type WagoRig, type WagoRigOptions } from './testing/wago-rig.test-fixture';

const channels: WagoRigOptions['channels'] = [
  { id: 'lamp', capabilities: ['output'] },
  { id: 'power', capabilities: ['measurement'] },
];

describe('WagoDeviceProvider', () => {
  let rig: WagoRig;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-09-05T12:00:00.000Z'));
  });

  afterEach(() => {
    rig.stop();
    jest.useRealTimers();
  });

  const start = async (options: WagoRigOptions = {}) => {
    rig = await createWagoRig({ channels, ...options });
    await rig.start();
  };
  const settle = () => jest.advanceTimersByTimeAsync(0);

  function observe(deviceId = '1') {
    const observer = {
      ...{ snapshot: jest.fn(), settled: jest.fn(), readings: jest.fn(), health: jest.fn() },
      ...{ event: jest.fn(), device: jest.fn(), interrupted: jest.fn() },
    };
    const observation = rig.provider.observe(deviceId, observer as DeviceObserver);
    return { observer, observation };
  }

  it('hands over the whole picture its controllers name, and nothing else', async () => {
    await start();
    const picture = (await rig.provider.describe('1'))?.picture;
    const ask = (kind: 'product' | 'logo', key: string) =>
      rig.provider.picture({ kind, key, signal: new AbortController().signal });
    const image = Buffer.from((await ask('product', picture?.product ?? '')) ?? []);
    expect(image.subarray(8, 12).toString()).toBe('WEBP');
    // The size a WebP file says it has.
    expect(image.readUInt32LE(4)).toBe(image.length - 8);
    expect([await ask('logo', '751-9301'), await ask('product', 'other')]).toEqual([null, null]);
  });

  describe('readiness', () => {
    it('is there with a licence and the MQTT subscriptions', async () => {
      await start();
      expect(rig.register).toHaveBeenCalledWith(rig.provider);
      expect(rig.registration.setReady).toHaveBeenLastCalledWith(true);
      rig.provider.onModuleDestroy();
      expect(rig.registration.unregister).toHaveBeenCalled();
    });

    it('says in both languages that the licence lacks the module', async () => {
      await start({ licensed: false });
      expect(rig.registration.setReady).toHaveBeenLastCalledWith(false, {
        en: expect.stringContaining('license'),
        de: expect.stringContaining('Lizenz'),
      });
    });

    it('is missing while the MQTT server cannot be reached, and comes back with it', async () => {
      rig = await createWagoRig();
      rig.broker.subscribe.mockRejectedValue(new Error('broker unavailable'));
      await rig.live.onModuleInit();
      await rig.provider.onModuleInit();
      expect(rig.registration.setReady).toHaveBeenLastCalledWith(false, {
        en: expect.stringContaining('MQTT'),
        de: expect.stringContaining('MQTT'),
      });
      rig.broker.subscribe.mockResolvedValue({ unsubscribe: jest.fn() } as never);
      await jest.advanceTimersByTimeAsync(60_000);
      expect(rig.registration.setReady).toHaveBeenLastCalledWith(true);
    });
  });

  describe('the list of controllers', () => {
    it('holds the claimed ones, and is announced again only when it changed', async () => {
      await start();
      await rig.tables.controllers.insert(controllerRow({ id: 2, hardwareId: 'announced' }));
      rig.registration.changed.mockClear();
      await jest.advanceTimersByTimeAsync(120_000);
      expect(rig.registration.changed).not.toHaveBeenCalled();
      await expect(rig.provider.list()).resolves.toMatchObject([{ id: '1', name: 'Workshop' }]);
      await expect(rig.provider.describe('2')).resolves.toBeNull();

      await rig.wago.remove(1);
      await settle();
      expect(rig.registration.changed).toHaveBeenCalledTimes(1);
      await expect(rig.provider.list()).resolves.toEqual([]);
    });

    it('shows the flows that do not fit the configuration, and works without that hint', async () => {
      await start({ nodes: [controlNode('n', { parts: ['gone'], action: 'set' }, { resourceId: 1, flowId: 2 })] });
      const device = await rig.provider.describe('1');
      expect(device?.attention).toMatchObject([{ key: 'flow:gone' }]);
      rig.findNodes.mockRejectedValue(new Error('flow lookup failed'));
      await jest.advanceTimersByTimeAsync(FLOW_NODES_MAX_AGE_MS);
      await expect(rig.provider.describe('1')).resolves.toMatchObject({ id: '1', attention: [] });
      expect(rig.context.logger.warn).toHaveBeenCalledWith(expect.stringContaining('flow lookup failed'));
    });

    it('shows a fault and a rejected configuration at once', async () => {
      await start();
      // The diagnostics take states with a real content hash only.
      await rig.controller.state({ contentHash: 'a'.repeat(64) });
      await rig.controller.fault('lamp', 'device_write_failed');
      await rig.tables.configurationRevisions.insert(
        revisionRow({ controllerId: 1, revision: 2, state: 'rejected', snapshot: '{}' }),
      );
      const keysOf = async () => (await rig.provider.describe('1'))?.attention?.map(({ key }) => key);
      await expect(keysOf()).resolves.toEqual(['configuration-rejected', 'fault:lamp']);
      // A later one that was not rejected.
      await rig.tables.configurationRevisions.insert(
        revisionRow({ controllerId: 1, revision: 3, state: 'published', snapshot: '{}' }),
      );
      await expect(keysOf()).resolves.toEqual(['fault:lamp']);
    });

    it('looks for flows once for all controllers, and not again for every step that asks', async () => {
      await start();
      await rig.tables.controllers.insert(controllerRow({ id: 2, hardwareId: 'second', trustState: 'claimed' }));
      await rig.provider.list();
      const lookups = rig.findNodes.mock.calls.length;
      for (let step = 0; step < 20; step++) await rig.provider.describe('1');
      await rig.provider.list();
      expect(rig.findNodes).toHaveBeenCalledTimes(lookups);
    });

    it('is not read again by a refresh that found nothing new', async () => {
      await start();
      observe();
      await settle();
      const describe = jest.spyOn(rig.directory, 'describe');
      await jest.advanceTimersByTimeAsync(180_000);
      expect(describe).not.toHaveBeenCalled();
      await rig.tables.controllers.update({ id: 1 }, { name: 'Renamed' });
      await jest.advanceTimersByTimeAsync(60_000);
      expect(describe).toHaveBeenCalledTimes(1);
    });
  });

  describe('with two MQTT servers', () => {
    const OTHER_SERVER = 9;
    let other: FakeController;

    const startWithTwo = async (down: number[] = []) => {
      rig = await createWagoRig({ channels });
      await rig.tables.controllers.insert(
        controllerRow({ id: 2, hardwareId: 'second', trustState: 'claimed', mqttServerId: OTHER_SERVER }),
      );
      other = new FakeController(rig.broker, 'second', OTHER_SERVER);
      down.forEach((serverId) => rig.broker.down.add(serverId));
      await rig.start();
    };
    const turnOff = () =>
      rig.provider.execute({
        ...{ deviceId: '1', part: 'lamp', action: 'set', arguments: { value: false }, origin: 'flow' },
        ...{ executionId: '33333333-3333-4333-8333-333333333333', correlationId: null, flow: null },
      });
    const healthOf = async (id: string) => (await rig.provider.describe(id))?.health;

    it('works with the one that answers, and says what is wrong with the controllers of the other', async () => {
      await startWithTwo([OTHER_SERVER]);
      expect(rig.registration.setReady.mock.calls.every(([ready]) => ready)).toBe(true);
      const { observer } = observe();
      await rig.controller.state({ outputs: { lamp: true } });
      await settle();
      expect(observer.snapshot).toHaveBeenLastCalledWith(
        expect.objectContaining({ health: expect.objectContaining({ state: 'reachable' }) }),
        expect.anything(),
      );
      await expect(turnOff()).resolves.toEqual({ outcome: 'confirmed' });
      await expect(healthOf('2')).resolves.toMatchObject({ state: 'unreachable', reason: 'broker_disconnected' });
    });

    it('hears the other one seconds after it answers, starting with a baseline', async () => {
      await startWithTwo([OTHER_SERVER]);
      const { observer } = observe('2');
      await settle();
      rig.broker.down.clear();
      await jest.advanceTimersByTimeAsync(5_000);
      await expect(healthOf('2')).resolves.toMatchObject({ state: 'unknown', reason: 'not_reported' });
      observer.snapshot.mockClear();
      await other.state({ revision: null, contentHash: null });
      expect(observer.readings).not.toHaveBeenCalled();
      expect(observer.event).not.toHaveBeenCalled();
    });

    it('stays ready through a restart of one server, whose controllers start over', async () => {
      await startWithTwo();
      rig.registration.setReady.mockClear();
      await rig.controller.state({ outputs: { lamp: false } });
      const { observer } = observe();
      await settle();
      rig.broker.down.add(OTHER_SERVER);
      rig.broker.down.add(2);
      await jest.advanceTimersByTimeAsync(90_000);
      await expect(healthOf('1')).resolves.toMatchObject({ state: 'unreachable', reason: 'broker_disconnected' });
      expect(observer.interrupted).toHaveBeenCalled();
      observer.snapshot.mockClear();
      rig.broker.down.clear();
      await jest.advanceTimersByTimeAsync(5_000);
      // Nothing was heard yet: the subscription alone makes no value count again.
      expect(observer.snapshot).not.toHaveBeenCalled();
      await rig.controller.state({ outputs: { lamp: true } });
      expect(observer.snapshot).toHaveBeenCalledTimes(1);
      expect(observer.readings).not.toHaveBeenCalled();
      expect(rig.registration.setReady.mock.calls.every(([ready]) => ready)).toBe(true);
    });
  });

  it.each([
    { name: 'before the first message', prepare: async () => undefined, health: { state: 'unknown' } },
    { name: 'while it is heard', prepare: () => rig.controller.state(), health: { state: 'reachable', reason: null } },
    {
      name: 'after its last will',
      prepare: async () => {
        await rig.controller.state();
        await rig.controller.lastWill();
      },
      health: { state: 'unreachable', reason: 'device_unreachable', since: '2026-09-05T12:00:00.000Z' },
    },
    {
      name: 'after silence',
      prepare: async () => {
        await rig.controller.state();
        await jest.advanceTimersByTimeAsync(26_000);
      },
      health: { state: 'stale', reason: 'stale' },
    },
    {
      name: 'while its runtime is not confirmed',
      prepare: async () => {
        await rig.controller.state();
        rig.wago.blockRuntime(1);
      },
      health: { state: 'unknown', reason: 'runtime_check', since: null },
    },
    {
      name: 'when it is gone and not confirmed',
      prepare: async () => {
        await rig.controller.state();
        await rig.controller.lastWill();
        rig.wago.blockRuntime(1);
      },
      health: { state: 'unreachable' },
    },
  ])('reports the health $name', async ({ prepare, health }) => {
    await start();
    await prepare();
    await expect(rig.provider.describe('1')).resolves.toMatchObject({ health });
  });

  describe('an observation', () => {
    const heard = async () => {
      await rig.controller.state({ outputs: { lamp: false } });
      await rig.controller.measure('power', 1_500);
    };

    it('starts with everything known, then tells only what changed', async () => {
      await start();
      await heard();
      const { observer } = observe();
      await settle();
      expect(observer.snapshot).toHaveBeenCalledWith(
        expect.objectContaining({ id: '1', health: expect.objectContaining({ state: 'reachable' }) }),
        [
          { part: 'lamp', state: 'output', reading: expect.objectContaining({ available: true, value: false }) },
          {
            part: 'power',
            state: 'measurement',
            reading: expect.objectContaining({ available: true, value: 1.5 }),
          },
        ],
      );
      await jest.advanceTimersByTimeAsync(2_000);
      expect(observer.readings).not.toHaveBeenCalled();
      await rig.controller.measure('power', 2_000);
      expect(observer.readings.mock.calls).toEqual([
        [[expect.objectContaining({ part: 'power', reading: expect.objectContaining({ value: 2 }) })], { live: true }],
      ]);
    });

    it('is interrupted by silence, and starts over with what is true then', async () => {
      await start();
      await heard();
      const { observer } = observe();
      await settle();
      await jest.advanceTimersByTimeAsync(26_000);
      expect(observer.health.mock.calls).toEqual([[expect.objectContaining({ state: 'stale' })]]);
      expect(observer.interrupted.mock.calls).toEqual([['stale']]);
      await rig.controller.state({ outputs: { lamp: true } });
      expect(observer.snapshot).toHaveBeenCalledTimes(2);
      // The measurement is from before the silence; its next value is the first one that counts again.
      await rig.controller.measure('power', 9_000);
      expect(observer.readings).toHaveBeenCalledWith(
        [expect.objectContaining({ part: 'power', reading: expect.objectContaining({ value: 9 }) })],
        { live: false },
      );
    });

    it('tells of a fault with its data, unless the channel is not there', async () => {
      await start();
      await heard();
      const { observer } = observe();
      await settle();
      await rig.controller.fault('lamp', 'device_write_failed', 'The output could not be written.');
      const [[event]] = observer.event.mock.calls;
      expect(event).toMatchObject({
        part: 'lamp',
        event: 'fault',
        data: { code: 'device_write_failed', message: 'The output could not be written.' },
      });
      expect(event.id).toBe(`${event.data.streamId}:${event.data.sequence}`);
    });

    it('keeps a fault to itself while the runtime is not confirmed', async () => {
      await start();
      await heard();
      const { observer } = observe();
      await settle();
      rig.wago.blockRuntime(1);
      await rig.controller.fault('lamp', 'device_write_failed');
      expect(observer.event).not.toHaveBeenCalled();
      expect(observer.interrupted.mock.calls).toEqual([['runtime_check']]);
    });

    it('tells of a new configuration, and of the removal of the controller', async () => {
      await start();
      await heard();
      const [{ observer }, other] = [observe(), observe('7')];
      await settle();
      expect(other.observer.device).toHaveBeenCalledWith(null);
      await rig.apply([{ id: 'lamp', capabilities: ['output'] }], { revision: 2, contentHash: 'next' });
      await rig.live.refresh();
      await settle();
      expect(observer.device).toHaveBeenCalledWith(expect.objectContaining({ parts: [expect.anything()] }));
      expect(observer.interrupted).toHaveBeenCalledWith('configuration_pending');
      await rig.wago.remove(1);
      await settle();
      await rig.live.refresh();
      await settle();
      expect(observer.device).toHaveBeenLastCalledWith(null);
      expect(observer.device).toHaveBeenCalledTimes(2);
    });

    it('tries again after the controller could not be read, and says nothing after its release', async () => {
      await start();
      jest.spyOn(rig.directory, 'describe').mockRejectedValueOnce(new Error('storage is busy'));
      const { observer, observation } = observe();
      await settle();
      expect(rig.context.logger.warn).toHaveBeenCalledWith(expect.stringContaining('storage is busy'));
      expect(observer.snapshot).not.toHaveBeenCalled();
      await rig.live.refresh();
      await settle();
      expect(observer.snapshot).toHaveBeenCalledTimes(1);
      observation.release();
      await heard();
      await rig.controller.fault('lamp');
      await rig.live.refresh();
      await settle();
      expect(observer.readings).not.toHaveBeenCalled();
      expect(observer.event).not.toHaveBeenCalled();
    });
  });
});
