import type { ChannelSample } from './model';
import { createWagoRig, type WagoRig, type WagoRigOptions } from '../testing/wago-rig.test-fixture';
import { HARDWARE_ID, STREAM_A, STREAM_B } from '../testing/fake-controller.test-fixture';
import { encodeMeasurement } from '../../../measurement-contract';
import { controllerRow, revisionRow } from '../../rows.test-utils';
import plugin from '../../plugin';

const NOW = new Date('2026-09-05T12:00:00.000Z');
const SLOW_RUNTIME = '[]';

describe('WagoLiveState', () => {
  let rig: WagoRig;
  const changes: Array<{ controllerId: number | null; fault?: ChannelSample }> = [];

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    changes.length = 0;
  });

  afterEach(() => {
    rig.stop();
    jest.useRealTimers();
  });

  async function start(options: WagoRigOptions = {}) {
    rig = await createWagoRig(options);
    await rig.live.onModuleInit();
    rig.live.onChange((change) => changes.push(change));
    return rig;
  }

  const read = (channelId = 'door', category = 'state') => {
    const sample = rig.live.read({ controllerId: 1, channelId, category });
    return sample && { ...sample, ...rig.live.freshness(sample) };
  };
  const pass = (ms: number) => jest.advanceTimersByTimeAsync(ms);
  const mixed: WagoRigOptions = {
    channels: [
      { id: 'sensor', capabilities: ['input'] },
      { id: 'relay', capabilities: ['output'] },
      { id: 'power', capabilities: ['measurement'] },
    ],
  };

  describe('subscriptions', () => {
    it('starts with an unreachable broker, says so, and tries again', async () => {
      rig = await createWagoRig();
      rig.broker.subscribe.mockRejectedValueOnce(new Error('broker unavailable'));
      await expect(rig.live.onModuleInit()).resolves.toBeUndefined();
      expect(rig.live.subscribed).toBe(false);
      expect(rig.context.logger.warn).toHaveBeenCalledWith(expect.stringContaining('broker unavailable'));
      await pass(5_000);
      expect(rig.live.subscribed).toBe(true);
      expect(rig.broker.subscribe).toHaveBeenCalledTimes(2);
    });

    it('starts, and follows changes, while a server never answers', async () => {
      rig = await createWagoRig();
      rig.broker.subscribe.mockImplementation(() => new Promise(() => undefined));
      await rig.live.onModuleInit();
      await rig.tables.controllers.update({ id: 1 }, { name: 'Renamed' });
      await pass(60_000);
      expect(rig.live.roster).toContain('Renamed');
    });

    it('logs a failed periodic refresh and keeps the subscriptions it has', async () => {
      await start();
      rig.broker.subscribe.mockRejectedValueOnce(new Error('broker unavailable'));
      await pass(60_000);
      expect(rig.context.logger.warn).toHaveBeenCalledWith(expect.stringContaining('broker unavailable'));
      await rig.controller.state({ outputs: { door: true } });
      expect(read()).toMatchObject({ value: true });
    });

    it('says once that a server fails, and does not pile up tries while one runs', async () => {
      await start();
      rig.broker.down.add(2);
      await pass(120_000);
      expect(rig.context.logger.warn).toHaveBeenCalledTimes(1);
      rig.broker.subscribe.mockClear();
      rig.broker.subscribe.mockImplementation(() => new Promise(() => undefined));
      await pass(30_000);
      expect(rig.broker.subscribe).toHaveBeenCalledTimes(1);
    });

    it('does not let a server that hangs hold up a changed controller', async () => {
      await start();
      rig.broker.subscribe.mockImplementation(() => new Promise(() => undefined));
      void rig.live.refresh();
      await pass(0);
      await rig.tables.controllers.update({ id: 1 }, { name: 'Renamed' });
      void rig.live.refresh();
      await pass(0);
      expect(rig.live.roster).toContain('Renamed');
    });

    it('leaves a server whose last controller is gone', async () => {
      await start();
      await rig.tables.controllers.update({ id: 1 }, { mqttServerId: 3 });
      await rig.live.refresh();
      rig.broker.subscribe.mockClear();
      await rig.live.refresh();
      expect(rig.broker.subscribe.mock.calls.map(([serverId]) => serverId)).toEqual([3]);
      await rig.controller.state({ outputs: { door: true } }, { serverId: 2 });
      expect(read()).toBeNull();
    });

    it('fails the start when the settings cannot be read or the prefix is invalid', async () => {
      rig = await createWagoRig();
      rig.spy.settings.get.mockRejectedValueOnce(new Error('settings unavailable'));
      await expect(rig.live.onModuleInit()).rejects.toThrow('settings unavailable');
      rig.spy.settings.get.mockResolvedValueOnce({
        id: 1,
        defaultMqttServerId: 2,
        operationalPrefix: 'bad/#',
      } as never);
      await expect(rig.live.onModuleInit()).rejects.toThrow();
      expect(rig.broker.subscribe).not.toHaveBeenCalled();
    });

    it('registers the plugin before the host storage is available', async () => {
      rig = await createWagoRig();
      const open = jest.spyOn(rig.context.storage, 'open').mockImplementation(() => {
        throw new Error('Host storage is not available yet');
      });
      expect(() => plugin.register(rig.context)).not.toThrow();
      expect(open).not.toHaveBeenCalled();
      open.mockRestore();
    });

    it('drops a subscription that came back after the shutdown', async () => {
      rig = await createWagoRig();
      const unsubscribe = jest.fn();
      let connected!: () => void;
      rig.broker.subscribe.mockImplementationOnce(
        () => new Promise((resolve) => (connected = () => resolve({ unsubscribe } as never))),
      );
      const started = rig.live.refresh();
      await pass(0);
      rig.live.onModuleDestroy();
      connected();
      await started;
      expect(unsubscribe).toHaveBeenCalled();
      await rig.live.refresh();
      expect(rig.broker.subscribe).toHaveBeenCalledTimes(1);
    });

    it('takes a controller in at once when the plugin reports a change', async () => {
      await start();
      await rig.wago.onApplicationBootstrap();
      const before = rig.live.roster;
      await rig.tables.controllers.insert(
        controllerRow({ id: 2, hardwareId: 'second', trustState: 'claimed', mqttServerId: 2 }),
      );
      rig.wago['controllersChanged']();
      await pass(0);
      expect(rig.live.roster).not.toBe(before);
      expect(changes).toContainEqual({ controllerId: null });
    });
  });

  it('takes the messages of a controller one after the other', async () => {
    await start();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const channels = jest.spyOn(rig.live as never as { channels(): Promise<unknown> }, 'channels');
    channels.mockImplementationOnce(async () => {
      await held;
      return [{ id: 'door', capabilities: ['output'] }];
    });
    const first = rig.controller.state({ outputs: { door: false } });
    const second = rig.controller.state({ outputs: { door: true } });
    await pass(0);
    expect(channels).toHaveBeenCalledTimes(1);
    release();
    await Promise.all([first, second]);
    expect(read()).toMatchObject({ sequence: 2, value: true });
  });

  it('keeps a value with its source, and says that something changed', async () => {
    await start();
    expect(read()).toBeNull();
    expect(rig.live.connection(1)).toBe('unheard');
    expect(rig.live.heardAt(1)).toBeNull();
    await rig.controller.state({ outputs: { door: true } });
    expect(read()).toMatchObject({ value: true, sequence: 1, streamId: STREAM_A, available: true });
    expect(rig.live.connection(1)).toBe('current');
    expect(rig.live.heardAt(1)).toBe(NOW.toISOString());
    expect(changes).toEqual([{ controllerId: 1 }]);
    expect(rig.spy.controllers.get).not.toHaveBeenCalled();
  });

  describe('freshness', () => {
    it.each([
      { capabilities: undefined, silence: 24_000, available: true },
      { capabilities: undefined, silence: 26_000, available: false },
      { capabilities: SLOW_RUNTIME, silence: 26_000, available: true },
      { capabilities: SLOW_RUNTIME, silence: 91_000, available: false },
    ])(
      'counts a value after $silence ms with $capabilities: $available',
      async ({ available, silence, ...options }) => {
        await start(options);
        await rig.controller.state({ outputs: { door: true } });
        await pass(silence);
        expect(read()).toMatchObject({ value: true, available, stale: !available });
        expect(rig.live.connection(1)).toBe(available ? 'current' : 'stale');
      },
    );

    it('does not count a retained value that is old already, or one sent while offline', async () => {
      await start({ capabilities: SLOW_RUNTIME });
      const old = new Date(Date.now() - 90_001).toISOString();
      await rig.controller.state({ outputs: { door: true }, timestamp: old });
      expect(read()).toMatchObject({ available: false, stale: true });
      await rig.controller.state({ outputs: { door: true }, connected: false });
      expect(read()).toMatchObject({ available: false, stale: false, offline: true });
      expect(rig.live.connection(1)).toBe('offline');
    });

    it.each([42, 2_100, 5_000])('accepts a controller clock that is %i ms ahead', async (skew) => {
      await start({ capabilities: SLOW_RUNTIME });
      await rig.controller.state({
        outputs: { door: true },
        timestamp: new Date(Date.now() + skew).toISOString(),
      });
      expect(read()).toMatchObject({ available: true });
      // Not retained, or the broker would hand it over again once it is no longer ahead.
      await rig.controller.send('state', {
        ...{ connected: true, revision: 1, contentHash: 'hash', outputs: { door: false } },
        timestamp: new Date(Date.now() + 5_001).toISOString(),
      });
      expect(read()).toMatchObject({ sequence: 1 });
      await pass(skew + 90_001);
      expect(read()).toMatchObject({ available: false, stale: true });
    });

    it('counts a measurement for 90 s, as long as the controller itself is heard', async () => {
      await start({ channels: [{ id: 'power', capabilities: ['measurement'] }] });
      await rig.controller.state();
      await rig.controller.measure('power', 1_000);
      const heartbeats = async (duration: number) => {
        for (let elapsed = 0; elapsed < duration; elapsed += 10_000) {
          await pass(10_000);
          await rig.controller.state();
        }
      };
      await heartbeats(30_000);
      expect(read('power', 'measurement')).toMatchObject({ available: true });
      await heartbeats(60_000);
      await pass(1_000);
      expect(read('power', 'measurement')).toMatchObject({ available: false, stale: true });
    });

    it('needs a fresh sign of the controller even for a fresh measurement', async () => {
      await start(mixed);
      const sourceTime = new Date().toISOString();
      await rig.controller.state({ timestamp: new Date(Date.now() - 90_001).toISOString() });
      await rig.controller.measure('power', 500);
      expect(read('power', 'measurement')).toMatchObject({ stale: false, connectionStale: true, available: false });
      // Back with the same source time: the measurement is still from the time before.
      await rig.controller.state({ timestamp: sourceTime });
      expect(read('power', 'measurement')).toMatchObject({ connectionStale: false, available: false });
      await rig.controller.measure('power', 500);
      expect(read('power', 'measurement')).toMatchObject({ available: true });
    });

    it('does not count any value while the runtime of the controller is not confirmed', async () => {
      await start();
      await rig.controller.state({ outputs: { door: true } });
      rig.wago.blockRuntime(1);
      expect(read()).toMatchObject({ available: false });
    });
  });

  describe('interruptions', () => {
    it('ends with the last will of the current connection only', async () => {
      await start();
      await rig.controller.state({ outputs: { door: true } });
      await rig.controller.lastWill({ streamId: STREAM_B, connection: 1 });
      expect(read()).toMatchObject({ available: true });
      await rig.controller.lastWill();
      expect(read()).toMatchObject({ available: false, offline: true });
      expect(rig.live.connection(1)).toBe('offline');
      rig.controller.connection = 2;
      await rig.controller.state({ outputs: { door: true } });
      await rig.controller.lastWill({ streamId: STREAM_A, connection: 1 });
      expect(read()).toMatchObject({ available: true });
    });

    it('does not revive a value that the messages since then leave out', async () => {
      await start(mixed);
      await rig.controller.state({ inputs: { sensor: true } });
      await rig.controller.state({ connected: false, inputs: {} });
      await rig.controller.state({ inputs: {} });
      expect(read('sensor')).toMatchObject({ value: true, available: false });
      await rig.controller.state({ inputs: undefined });
      expect(read('sensor')).toMatchObject({ available: false });
      await rig.controller.state({ inputs: { sensor: true } });
      expect(read('sensor')).toMatchObject({ available: true });
    });

    it('does not count a measurement from before the interruption that arrives after it', async () => {
      await start(mixed);
      await rig.controller.state();
      const before = new Date().toISOString();
      await pass(10);
      await rig.controller.state({ connected: false });
      await pass(10);
      await rig.controller.state();
      await rig.controller.measure('power', 500, { timestamp: before });
      expect(read('power', 'measurement')).toMatchObject({ available: false });
      await rig.controller.measure('power', 500);
      expect(read('power', 'measurement')).toMatchObject({ available: true });
    });

    it('does not count values while the hardware of the controller is unavailable', async () => {
      await start(mixed);
      const readiness = (hardwareAvailable: boolean) => ({
        readiness: { configurationAccepted: true, hardwareAvailable, ready: hardwareAvailable, errors: [] },
      });
      await rig.controller.state({ inputs: { sensor: true } });
      await rig.controller.measure('power', 500);
      await rig.controller.state({ inputs: { sensor: true }, ...readiness(false) });
      await rig.controller.measure('power', 500);
      expect(rig.live.connection(1)).toBe('hardware_unavailable');
      expect([read('sensor')?.available, read('power', 'measurement')?.available]).toEqual([false, false]);
      await rig.controller.state({ inputs: { sensor: true }, ...readiness(true) });
      expect([read('sensor')?.available, read('power', 'measurement')?.available]).toEqual([true, false]);
      await rig.controller.measure('power', 500);
      expect(read('power', 'measurement')).toMatchObject({ available: true });
    });

    it('does not count values until the controller reports the applied configuration', async () => {
      await start(mixed);
      await rig.controller.state({ inputs: { sensor: true } });
      await rig.apply(mixed.channels ?? [], { revision: 2, contentHash: 'new-hash' });
      await rig.live.refresh();
      expect(rig.live.connection(1)).toBe('configuration_pending');
      await rig.controller.state({ inputs: { sensor: true } });
      expect(read('sensor')).toMatchObject({ available: false });
      await rig.controller.state({ inputs: { sensor: true }, revision: 2, contentHash: 'wrong-hash' });
      expect(read('sensor')).toMatchObject({ available: false, contentHash: 'wrong-hash' });
      await rig.controller.state({ inputs: { sensor: true }, revision: 2, contentHash: 'new-hash' });
      expect(read('sensor')).toMatchObject({ available: true });
    });
  });

  describe('messages', () => {
    it('ignores another MQTT server and another controller', async () => {
      await start();
      await rig.controller.state({ outputs: { door: true } }, { serverId: 3 });
      const body = JSON.stringify({ streamId: STREAM_A, connection: 1 });
      await rig.broker.deliver(2, 'attraccess/wago/v1/controllers/other/last-will', body);
      expect(read()).toBeNull();
      expect(changes).toEqual([]);
    });

    it('ignores duplicate and older messages, each category on its own', async () => {
      await start(mixed);
      await rig.controller.state({ sequence: 50, inputs: { sensor: false } });
      await rig.controller.measure('power', 500, { sequence: 1 });
      await rig.controller.state({ sequence: 51, inputs: { sensor: true } });
      await rig.controller.measure('power', 999, { sequence: 1 });
      await pass(10);
      await rig.controller.state({ sequence: 1, inputs: { sensor: false } });
      expect(read('sensor')).toMatchObject({ value: true, sequence: 51 });
      expect(read('power', 'measurement')).toMatchObject({ value: 500, available: true });
    });

    it('takes a restarted controller over, and nothing from before its restart', async () => {
      await start(mixed);
      await rig.controller.state({ inputs: { sensor: true } });
      await rig.controller.state({ streamId: STREAM_B, inputs: { sensor: false } });
      // Same source time: not known to be newer.
      expect(read('sensor')).toMatchObject({ streamId: STREAM_A });
      await pass(1);
      await rig.controller.state({ streamId: STREAM_B, inputs: { sensor: false } });
      await rig.controller.state({ streamId: STREAM_A, inputs: { sensor: true } });
      await rig.controller.measure('power', 500, { streamId: STREAM_A });
      expect(read('sensor')).toMatchObject({ value: false, streamId: STREAM_B, available: true });
      expect(read('power', 'measurement')).toBeNull();
    });

    it('needs a state message before anything else of a new stream', async () => {
      await start(mixed);
      await rig.controller.measure('power', 500);
      expect(read('power', 'measurement')).toBeNull();
      expect(rig.context.logger.warn).toHaveBeenCalledWith(expect.stringContaining('unestablished or retired'));
    });

    it('stops counting anything after too many restarts, instead of forgetting the old ones', async () => {
      await start(mixed);
      await rig.controller.state();
      for (let index = 1; index <= 129; index++) {
        await pass(1);
        const streamId = `33333333-3333-4333-8333-${index.toString().padStart(12, '0')}`;
        await rig.controller.state({ streamId, inputs: { sensor: true } });
      }
      expect(rig.live.connection(1)).toBe('untracked');
      await rig.controller.state({ inputs: { sensor: false } });
      expect(read('sensor')).toMatchObject({ value: true, available: false });
    });

    it('drops values that do not fit what the channel can do, and invalid messages', async () => {
      await start(mixed);
      await rig.controller.state({ outputs: { sensor: true, power: true }, inputs: { relay: true } });
      await rig.controller.measure('sensor', 500);
      for (const invalid of [{ sequence: 0 }, { value: 0.5 }, { unit: 'kilowatt' }, { kind: 'unknown' }])
        await rig.controller.measure('power', 500, invalid);
      await rig.controller.measure('unknown-channel', 500);
      expect([read('sensor'), read('relay'), read('power', 'measurement')]).toEqual([null, null, null]);
    });

    it.each([
      { raw: 0.5, unit: 'ampere', wire: { unit: 'milliampere', value: 500 } },
      { raw: 42, unit: 'percent', wire: { unit: 'millipercent', value: 42_000 } },
      {
        raw: Number.MAX_SAFE_INTEGER,
        unit: 'watt-hour',
        wire: { unit: 'watt-hour', value: Number.MAX_SAFE_INTEGER },
      },
    ])('keeps what the encoder of the runtime sends: $unit', async ({ raw, unit, wire }) => {
      await start(mixed);
      await rig.controller.state();
      const encoded = encodeMeasurement('power', raw, { unit, scale: 1, offset: 0, kind: 'live' });
      await rig.controller.send('measurements', encoded as unknown as Record<string, unknown>);
      expect(read('power', 'measurement')).toMatchObject(wire);
    });
  });

  describe('faults', () => {
    const faults = () => changes.filter(({ fault }) => fault).length;

    it.each([
      { capabilities: undefined, reported: 2 },
      { capabilities: SLOW_RUNTIME, reported: 4 },
    ])(
      'reports a fault repeated every 10 s $reported times in 40 s with $capabilities',
      async ({ capabilities, reported }) => {
        await start({ capabilities });
        await rig.controller.state();
        for (let repeat = 0; repeat < 4; repeat++) {
          await rig.controller.fault('door');
          await pass(10_000);
        }
        expect(faults()).toBe(reported);
        // Another fault is news at once.
        await rig.controller.fault('door', 'device_write_failed');
        expect(faults()).toBe(reported + 1);
      },
    );

    it('reports the same fault again after an interruption', async () => {
      await start();
      await rig.controller.state();
      await rig.controller.fault('door');
      await rig.controller.lastWill();
      rig.controller.connection = 2;
      await rig.controller.state();
      await rig.controller.fault('door');
      expect(faults()).toBe(2);
    });
  });

  describe('configurations', () => {
    it('reads only the newest applied revision, and forgets values of removed channels', async () => {
      await start();
      await rig.controller.state({ outputs: { door: true } });
      await rig.controller.fault('door');
      await rig.apply(null);
      rig.spy.configurationRevisions.find.mockClear();
      await rig.live.refresh();
      expect(rig.spy.configurationRevisions.find).not.toHaveBeenCalled();
      expect(read()).toBeNull();
      expect([rig.live['cache'].size, rig.live['reportedFaults'].size]).toEqual([0, 0]);
    });

    it('forgets everything about a removed controller', async () => {
      await start();
      await rig.controller.state({ outputs: { door: true } });
      await rig.tables.controllers.delete({ id: 1 });
      await rig.live.refresh();
      expect(rig.live.connection(1)).toBe('unheard');
      expect(read()).toBeNull();
      expect(rig.live.roster).toBe('[]');
    });

    it('gives a controller with an unreadable configuration no channels', async () => {
      await start();
      await rig.tables.configurationRevisions.delete({ controllerId: 1 });
      await rig.tables.configurationRevisions.insert(
        revisionRow({ controllerId: 1, revision: 1, state: 'applied', snapshot: '{' }),
      );
      await rig.live.refresh();
      await rig.controller.state({ outputs: { door: true } });
      expect(read()).toBeNull();
    });

    it('neither keeps nor reports anything of a disabled channel, until a later revision enables it', async () => {
      const channels = [
        { id: 'power', capabilities: ['measurement' as const] },
        { id: 'energy', capabilities: ['measurement' as const] },
      ];
      await start({ channels });
      await rig.controller.state();
      await rig.controller.measure('power', 1_000);
      expect(read('power', 'measurement')).toMatchObject({ value: 1_000 });

      await rig.apply([{ ...channels[0], enabled: false }, channels[1]]);
      await rig.live.refresh();
      changes.length = 0;
      await rig.controller.measure('power', 2_000);
      expect(rig.live.isDisabled(1, 'power')).toBe(true);
      expect(read('power', 'measurement')).toBeNull();
      expect(changes).toEqual([]);
      await rig.controller.measure('energy', 7);
      expect(read('energy', 'measurement')).toMatchObject({ value: 7 });

      await rig.apply(channels);
      await rig.live.refresh();
      await rig.controller.measure('power', 3_000);
      expect(read('power', 'measurement')).toMatchObject({ value: 3_000 });
    });
  });

  it('keeps a bounded number of values', async () => {
    const channels = Array.from({ length: 2_001 }, (_, index) => ({
      id: `channel-${index}`,
      capabilities: ['output' as const],
    }));
    await start({ channels });
    await rig.controller.state({ outputs: Object.fromEntries(channels.map(({ id }) => [id, true])) });
    expect(rig.live['cache'].size).toBe(2_000);
    expect(read('channel-2000')).toMatchObject({ value: true, hardwareId: HARDWARE_ID });
  });
});
