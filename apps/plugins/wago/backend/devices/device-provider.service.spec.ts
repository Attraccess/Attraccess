import type { DeviceObserver } from '@attraccess/plugins-backend-sdk';
import { controlNode } from '../persistence.test-utils';
import { controllerRow } from '../rows.test-utils';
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
      await expect(rig.provider.list()).resolves.toMatchObject([
        { id: '1', name: 'Workshop', type: 'controller', link: '/wago/controllers/1/configuration' },
      ]);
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
      await expect(rig.provider.describe('1')).resolves.toMatchObject({ id: '1', attention: [] });
      expect(rig.context.logger.warn).toHaveBeenCalledWith(expect.stringContaining('flow lookup failed'));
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
