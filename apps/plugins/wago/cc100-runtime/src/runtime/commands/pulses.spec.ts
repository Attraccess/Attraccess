import { MemoryDeviceAdapter } from '../../io/adapters';
import { JsonStateStore, WagoRuntime, hash, type Snapshot } from '../../runtime';
import {
  TestTransport,
  commands,
  createRuntimeFixture,
  desired,
  pulsedSnapshot,
  snapshot,
  validCommand,
} from '../../runtime.test-utils';

describe('WagoRuntime pulse lifecycle', () => {
  let transport: TestTransport;

  let device: MemoryDeviceAdapter;

  let runtime: WagoRuntime;

  beforeEach(async () => {
    ({ transport, device, runtime } = await createRuntimeFixture());
  });

  it('shuts off an accepted pulse after a newer pulse fails', async () => {
    // Control the test clock so disk persistence cannot expire the pulse before both writes settle.
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    try {
      const snapshot = pulsedSnapshot;
      const pulseSnapshot: Snapshot = {
        ...snapshot,
        logicalChannels: snapshot.logicalChannels.map((channel) => ({
          ...channel,
          pulse: { durationMs: 100 },
        })),
      };
      let resolvePulseWrite: (() => void) | undefined;
      let notifyPulseWriteStarted: (() => void) | undefined;
      const pulseWriteStarted = new Promise<void>((resolve) => {
        notifyPulseWriteStarted = resolve;
      });
      const writes: boolean[] = [];
      const delayedPulseDevice = {
        write: async (_point: Snapshot['physicalPoints'][number], value: boolean) => {
          writes.push(value);
          if (writes.length === 1) {
            notifyPulseWriteStarted?.();
            await new Promise<void>((resolve) => {
              resolvePulseWrite = resolve;
            });
          } else if (value) throw new Error('temporary failure');
        },
        read: async () => false,
      };
      runtime = new WagoRuntime({
        hardwareId: 'cc100-1',
        prefix: 'attraccess/wago',
        store: new JsonStateStore(`/tmp/wago-runtime-${Date.now()}-${Math.random()}.json`),
        transport: transport,
        device: delayedPulseDevice,
      });
      await runtime.start();
      await transport.send(desired, {
        protocolVersion: 1,
        revision: 1,
        contentHash: hash(pulseSnapshot),
        snapshot: pulseSnapshot,
      });

      const pulse = transport.send(commands, validCommand({ id: 'command-1', channelId: 'load', action: 'pulse' }));
      await pulseWriteStarted;
      const repeatedPulse = transport.send(
        commands,
        validCommand({ id: 'command-2', channelId: 'load', action: 'pulse' }),
      );
      resolvePulseWrite?.();
      await pulse;
      await repeatedPulse;
      expect(writes).toEqual([true, true]);
      await jest.advanceTimersByTimeAsync(99);
      expect(writes).toEqual([true, true]);
      await jest.advanceTimersByTimeAsync(1);

      expect(transport.published).toContainEqual(
        expect.objectContaining({
          topic: 'attraccess/wago/v1/controllers/cc100-1/acknowledgements',
          payload: expect.objectContaining({ id: 'command-1', status: 'accepted', error: undefined }),
        }),
      );
      expect(transport.published).toContainEqual(
        expect.objectContaining({
          topic: 'attraccess/wago/v1/controllers/cc100-1/acknowledgements',
          payload: expect.objectContaining({ id: 'command-2', status: 'rejected', error: 'device write failed' }),
        }),
      );
      expect(writes).toEqual([true, true, false]);
    } finally {
      jest.useRealTimers();
    }
  });

  it.each([false, true])(
    'verifies final OFF feedback %s while pulse shutdown persistence is pending',
    async (feedback) => {
      const monitored: Snapshot = {
        ...snapshot,
        physicalPoints: [...snapshot.physicalPoints, { id: 'input-1', hardwareProfile: '751-9301', channel: 1 }],
        logicalChannels: [
          {
            id: 'feedback',
            physicalPointId: 'input-1',
            profile: 'generic-monitored-input',
            capabilities: ['input'],
            disconnectPolicy: { mode: 'hold' },
          },
          {
            id: 'load',
            physicalPointId: 'output-1',
            profile: 'pulsed-lock-bank',
            capabilities: ['output', 'pulse', 'feedback'],
            disconnectPolicy: { mode: 'immediate' },
            pulse: { durationMs: 5 },
            feedback: { channelId: 'feedback', expected: 'match', timeoutMs: 15 },
          },
        ],
      };
      const store = new JsonStateStore(`/tmp/wago-runtime-${Date.now()}-${Math.random()}.json`);
      runtime = new WagoRuntime({
        hardwareId: 'cc100-1',
        prefix: 'attraccess/wago',
        store,
        transport: transport,
        device: device,
      });
      await runtime.start();
      await transport.send(desired, {
        protocolVersion: 1,
        revision: 1,
        contentHash: hash(monitored),
        snapshot: monitored,
      });
      let release!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      let entered!: () => void;
      const shutdownSaving = new Promise<void>((resolve) => {
        entered = resolve;
      });
      let completed!: () => void;
      const shutdownPublished = new Promise<void>((resolve) => {
        completed = resolve;
      });
      const persist = store.save.bind(store);
      jest.spyOn(store, 'save').mockImplementation(async (state) => {
        if (state.outputs.load === false) {
          entered();
          await held;
        }
        await persist(state);
      });
      const publish = transport.publish.bind(transport);
      jest.spyOn(transport, 'publish').mockImplementation(async (topic, payload, options) => {
        await publish(topic, payload, options);
        if (topic.endsWith('/state')) {
          const report = payload as { outputs?: Record<string, boolean> };
          if (report.outputs?.load === false) completed();
        }
      });
      jest.useFakeTimers();
      try {
        await transport.send(commands, validCommand({ id: 'command-1', channelId: 'load', action: 'pulse' }));
        await jest.advanceTimersByTimeAsync(5);
        await shutdownSaving;
        expect(device.values.get('751-9301:0')).toBe(false);
        const read = jest.spyOn(device, 'read');
        // The old ON deadline expires while the confirmed OFF is still waiting for disk.
        await jest.advanceTimersByTimeAsync(10);
        expect(read).not.toHaveBeenCalled();
        expect(transport.published).not.toContainEqual(
          expect.objectContaining({
            topic: 'attraccess/wago/v1/controllers/cc100-1/faults',
            payload: expect.objectContaining({ channelId: 'load', code: 'feedback_mismatch' }),
          }),
        );
        device.values.set('751-9301:1', feedback);
        await jest.advanceTimersByTimeAsync(5);
        expect(read).toHaveBeenCalledWith(monitored.physicalPoints[1]);
        const faults = transport.published.filter((entry) => entry.topic.endsWith('/faults'));
        expect(faults).toEqual(
          feedback
            ? [
                expect.objectContaining({
                  payload: expect.objectContaining({ channelId: 'load', code: 'feedback_mismatch' }),
                }),
              ]
            : [],
        );
      } finally {
        release();
        await shutdownPublished;
        jest.useRealTimers();
      }
    },
  );
});
