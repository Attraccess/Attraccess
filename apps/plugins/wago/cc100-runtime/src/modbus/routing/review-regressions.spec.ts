import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { hash, JsonStateStore, WagoRuntime } from '../../runtime';

import { ModbusDeviceRouter } from './adapter';
import { rtuFrame } from '../protocol/protocol';
import { QueuedModbusTransport, type SerialExchange } from '../transport/transport';

import { deferred, snapshot, harness, onboard, desired, command } from './review-regressions.test-utils';
describe('ATT-1059 independent review regressions', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });
  it('persists uncertainty before transmission and preserves the route after restart', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'wago-uncertain-output-'));
    const pending = deferred<Buffer>();
    const entered = deferred<void>();
    try {
      const s = snapshot();
      const path = join(directory, 'state.json');
      const store = new JsonStateStore(path);
      await store.save({ outputs: {}, commandIds: [], accepted: { revision: 1, contentHash: hash(s), snapshot: s } });
      const request = jest.fn(() => {
        entered.resolve();
        return pending.promise;
      });
      const publish = jest.fn(async () => undefined);
      const createRuntime = () =>
        new WagoRuntime({
          hardwareId: 'fixture',
          prefix: 'test',
          pairingCode: 'fixture',
          store: new JsonStateStore(path),
          device: new ModbusDeviceRouter(onboard, () => ({ request })),
          transport: { subscribe: async () => undefined, publish },
        });
      const runtime = createRuntime();
      await runtime.start();
      const writing = runtime.receiveCommand(command('incomplete-on'));
      await entered.promise;
      expect(await store.load()).toMatchObject({
        outputs: {},
        uncertainOutputChannelIds: ['output'],
        commandIds: ['incomplete-on'],
      });
      const restarted = createRuntime();
      await restarted.start();
      const next = structuredClone(s);
      next.modbus.devices[0].unitId = 2;
      await restarted.receiveDesired(desired(next));
      expect(publish).toHaveBeenCalledWith(
        expect.stringContaining('/configuration/reported'),
        {
          revision: 2,
          contentHash: hash(next),
          errors: [expect.objectContaining({ code: 'outputs_busy' })],
        },
        { retain: true },
      );
      await restarted.receiveCommand(command('incomplete-on'));
      expect(request).toHaveBeenCalledTimes(1);
      pending.reject(new Error('lost acknowledgement'));
      await writing;
      expect((await store.load()).uncertainOutputChannelIds).toEqual(['output']);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('does not transmit until uncertainty is saved, and does not transmit when that save fails', async () => {
    const s = snapshot();
    const request = jest.fn(async (_unit: number, pdu: Buffer) => pdu);
    const { runtime, store } = harness(s, new ModbusDeviceRouter(onboard, () => ({ request })));
    await runtime.start();
    const held = deferred<void>();
    const entered = deferred<void>();
    const save = store.save.bind(store);
    jest.spyOn(store, 'save').mockImplementation(async (state) => {
      if (state.uncertainOutputChannelIds?.length) {
        entered.resolve();
        await held.promise;
      }
      await save(state);
    });
    const writing = runtime.receiveCommand(command('unsaved-on'));
    await entered.promise;
    expect(request).not.toHaveBeenCalled();
    const failure = expect(writing).rejects.toThrow('disk failure');
    held.reject(new Error('disk failure'));
    await failure;
    expect(request).not.toHaveBeenCalled();
  });

  describe('with a full Modbus queue', () => {
    const readRequest = Buffer.from([3, 0, 12, 0, 1]);

    /** A runtime on the real transport, whose only queue place `fill` takes until the returned function runs. */
    async function fixture(prepare: (s: ReturnType<typeof snapshot>) => void = () => undefined) {
      const s = snapshot();
      Object.assign(s.modbus.connections[0], { queueLimit: 1, timeoutMs: 5000 });
      prepare(s);
      let reading = deferred<Buffer>();
      const writes: number[] = [];
      const exchange: SerialExchange = async (_connection, request) => {
        if (request[1] === 3) return reading.promise;
        writes.push(request.readUInt16BE(4));
        return request;
      };
      const transport = new QueuedModbusTransport(s.modbus.connections[0], exchange);
      const { runtime, store, published } = harness(s, new ModbusDeviceRouter(onboard, () => transport));
      const fill = () => {
        reading = deferred<Buffer>();
        const pending = transport.request(1, readRequest);
        pending.catch(() => undefined);
        return async () => {
          reading.resolve(rtuFrame(1, Buffer.from([3, 2, 0, 0])));
          await pending;
          await new Promise((resolve) => setTimeout(resolve, 5));
        };
      };
      const answers = () =>
        published.filter(({ topic }) => topic.endsWith('/acknowledgements')).map(({ payload }) => payload);
      const faults = () => published.filter(({ topic }) => topic.endsWith('/faults')).map(({ payload }) => payload);
      return { s, runtime, store, published, writes, fill, answers, faults };
    }

    it('rejects the command as not sent, attempts the same ID again and allows a routing change', async () => {
      const { s, runtime, store, published, writes, fill, answers, faults } = await fixture();
      await runtime.start();
      const drain = fill();
      await runtime.receiveCommand(command('queue-full'));
      expect(answers()).toEqual([expect.objectContaining({ status: 'rejected', code: 'device_write_failed' })]);
      expect(store.saved).toMatchObject({ commandIds: [], uncertainOutputChannelIds: [], outputs: {} });
      // Servers know no fault text for a full queue and would never clear it.
      expect(faults()).toEqual([expect.objectContaining({ channelId: 'output', code: 'device_write_failed' })]);
      await drain();
      expect(writes).toEqual([]);

      const next = structuredClone(s);
      next.modbus.devices[0].unitId = 2;
      await runtime.receiveDesired(desired(next));
      expect(published.filter(({ topic }) => topic.endsWith('/configuration/reported')).at(-1)?.payload).toEqual({
        revision: 2,
        contentHash: hash(next),
        errors: [],
      });

      await runtime.receiveCommand(command('queue-full', true, 2));
      expect(answers().at(-1)).toMatchObject({ status: 'accepted' });
      expect(writes).toEqual([1]);
    });

    it('reports a reading that found no place as a failed reading, which the next value clears', async () => {
      const { runtime, fill, faults } = await fixture();
      await runtime.start();
      const drain = fill();
      await runtime.publishMeasurements();
      expect(faults()).toEqual([expect.objectContaining({ channelId: 'energy-1', code: 'measurement_read_failed' })]);
      await drain();
    });

    it('keeps the uncertainty an earlier write left behind', async () => {
      const { runtime, store, fill } = await fixture();
      store.saved.uncertainOutputChannelIds = ['output'];
      await runtime.start();
      const drain = fill();
      await runtime.receiveCommand(command('queue-full'));
      expect(store.saved.uncertainOutputChannelIds).toEqual(['output']);
      await drain();
    });

    it('keeps the shutoff of a running pulse and schedules none for the refused one', async () => {
      const { runtime, store, writes, fill, answers } = await fixture((s) => {
        s.logicalChannels[1].capabilities.push('pulse');
        Object.assign(s.logicalChannels[1], { pulse: { durationMs: 150 } });
      });
      const pulse = (id: string) =>
        Buffer.from(
          JSON.stringify({
            id,
            channelId: 'output',
            action: 'pulse',
            expectedConfigurationRevision: 1,
            expiresAt: '2099-01-01T00:00:00.000Z',
          }),
        );
      await runtime.start();
      let drain = fill();
      await runtime.receiveCommand(pulse('refused'));
      expect(answers().at(-1)).toMatchObject({ code: 'device_write_failed' });
      expect(store.saved).toMatchObject({ pendingPulseRoutes: [], pendingPulseChannelIds: [] });
      await drain();
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(writes).toEqual([]);

      await runtime.receiveCommand(pulse('running'));
      drain = fill();
      await runtime.receiveCommand(pulse('refused-too'));
      expect(store.saved.pendingPulseChannelIds).toEqual(['output']);
      expect(store.saved.pendingPulseRoutes).toHaveLength(1);
      await drain();
      await new Promise((resolve) => setTimeout(resolve, 1500));
      expect(writes).toEqual([1, 0]);
      expect(store.saved).toMatchObject({ outputs: { output: false }, pendingPulseRoutes: [] });
    });

    it('retries a disconnect shutoff that found the queue full, also when the state cannot be saved', async () => {
      const { runtime, store, writes, fill } = await fixture();
      await runtime.start();
      await runtime.receiveCommand(command('on'));
      const drain = fill();
      const save = jest.spyOn(store, 'save').mockRejectedValue(new Error('disk failure'));
      await runtime.setConnected(false).catch(() => undefined);
      expect(writes).toEqual([1]);
      save.mockRestore();
      await drain();
      await runtime.setConnected(false);
      expect(writes).toEqual([1, 0]);
    });
  });

  it('names a superseded configuration as the reason a queued request was not sent', async () => {
    const exchange = jest.fn<Promise<Buffer>, []>();
    const transport = new QueuedModbusTransport(snapshot().modbus.connections[0], exchange);
    await expect(transport.request(1, Buffer.from([6, 0, 12, 0, 1]), () => false)).rejects.toMatchObject({
      code: 'modbus_configuration_changed',
    });
    expect(exchange).not.toHaveBeenCalled();
  });

  it('knows that a write whose configuration changed while it was queued was not sent', async () => {
    const s = snapshot();
    const reading = deferred<Buffer>();
    const exchange = jest.fn<Promise<Buffer>, []>(() => reading.promise);
    const transport = new QueuedModbusTransport({ ...s.modbus.connections[0], timeoutMs: 5000 }, exchange);
    const router = new ModbusDeviceRouter(onboard, () => transport);
    router.configure(s);
    const first = transport.request(1, Buffer.from([3, 0, 12, 0, 1]));
    const failure = router.write(s.physicalPoints[0], true).then(
      () => undefined,
      (error: unknown) => error,
    );
    router.configure(s);
    reading.resolve(rtuFrame(1, Buffer.from([3, 2, 0, 0])));
    await first;
    const error = await failure;
    expect(error).toMatchObject({ code: 'modbus_configuration_changed' });
    expect(router.writeMayHaveBeenTransmitted(error)).toBe(false);
    expect(exchange).toHaveBeenCalledTimes(1);
  });

  it.each(['disconnect', 'pulse'])(
    'attempts scheduled %s LOW despite storage failure and reports configuration persistence failure',
    async (mode) => {
      jest.useFakeTimers();
      const s = snapshot();
      if (mode === 'pulse') {
        s.logicalChannels[1].capabilities.push('pulse');
        Object.assign(s.logicalChannels[1], { pulse: { durationMs: 10 } });
      }
      const values: number[] = [];
      const request = jest.fn(async (_unit: number, pdu: Buffer) => {
        values.push(pdu.readUInt16BE(3));
        return pdu;
      });
      const { runtime, store, published } = harness(s, new ModbusDeviceRouter(onboard, () => ({ request })));
      await runtime.start();
      await runtime.receiveCommand(
        mode === 'pulse'
          ? Buffer.from(
              JSON.stringify({
                id: 'energize',
                channelId: 'output',
                action: 'pulse',
                expectedConfigurationRevision: 1,
                expiresAt: '2099-01-01T00:00:00.000Z',
              }),
            )
          : command('energize'),
      );
      expect(store.saved).toMatchObject({ outputs: { output: true }, uncertainOutputChannelIds: [] });
      jest.spyOn(store, 'save').mockRejectedValue(new Error('disk failure'));
      if (mode === 'disconnect') await expect(runtime.setConnected(false)).rejects.toThrow('disk failure');
      else await jest.advanceTimersByTimeAsync(10);
      expect(values).toEqual([1, 0]);
      // The confirmation could not be saved: restart must still treat the old route as energized.
      expect(store.saved).toMatchObject({ outputs: { output: true }, uncertainOutputChannelIds: [] });
      const next = structuredClone(s);
      next.modbus.profiles[0].actions[0].address = 22;
      await runtime.receiveDesired(desired(next));
      expect(published.at(-1)?.payload.errors).toEqual([
        expect.objectContaining({ code: mode === 'pulse' ? 'configuration_commit_failed' : 'outputs_busy' }),
      ]);
      jest.restoreAllMocks();
      const restarted = harness(s, new ModbusDeviceRouter(onboard, () => ({ request })), store);
      await restarted.runtime.start();
      await restarted.runtime.receiveDesired(desired(next));
      expect(store.saved.accepted?.revision).toBe(mode === 'pulse' ? 2 : 1);
      expect(restarted.published).toContainEqual(
        expect.objectContaining({
          payload: {
            revision: 2,
            contentHash: hash(next),
            errors: mode === 'pulse' ? [] : [expect.objectContaining({ code: 'outputs_busy' })],
          },
        }),
      );
      await jest.advanceTimersByTimeAsync(100);
      expect(values[0]).toBe(1);
      expect(values.slice(1).every((value) => value === 0)).toBe(true);
      if (mode === 'pulse') expect(values.length).toBeGreaterThan(2);
      else expect(values).toEqual([1, 0]);
    },
  );

  it('retains write uncertainty on failed LOW persistence and blocks route changes', async () => {
    const s = snapshot();
    const request = jest.fn(async (_unit: number, pdu: Buffer) => pdu);
    const { runtime, store } = harness(s, new ModbusDeviceRouter(onboard, () => ({ request })));
    await runtime.start();
    await runtime.receiveCommand(command('confirmed-on'));
    const save = store.save.bind(store);
    const saving = jest.spyOn(store, 'save').mockImplementation(async (state) => {
      if (state.outputs.output === false && !state.uncertainOutputChannelIds?.length) throw new Error('disk failure');
      await save(state);
    });
    await expect(runtime.receiveCommand(command('off-save-fails', false))).rejects.toThrow(
      'failed to persist channel state',
    );
    expect(store.saved.outputs.output).toBe(true);
    saving.mockRestore();
    const next = structuredClone(s);
    next.modbus.devices[0].unitId = 2;
    await runtime.receiveDesired(desired(next));
    expect(store.saved.accepted?.revision).toBe(1);
    expect(store.saved.outputs.output).toBe(true);
    expect(request).toHaveBeenCalledTimes(2);
    await runtime.receiveCommand(command('retry-off', false));
    await runtime.receiveDesired(desired(next));
    expect(store.saved.accepted?.revision).toBe(2);
    expect(store.saved.uncertainOutputChannelIds).toEqual([]);
  });
});
