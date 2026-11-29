import { runtimeVersion } from './../manifest.json';
import { MemoryDeviceAdapter } from './io/adapters';
import { JsonStateStore, WagoRuntime, hash, type Snapshot } from './runtime';
import {
  TestTransport,
  commands,
  createRuntimeFixture,
  desired,
  pulsedSnapshot,
  snapshot,
  validCommand,
} from './runtime.test-utils';
import { shutdownRuntime } from './shutdown';

type DisconnectPolicy = Snapshot['logicalChannels'][number]['disconnectPolicy'];

/** One output per policy: `load` on DO1, then `load-2` on DO2 and so on. */
const outputsWith = (...policies: DisconnectPolicy[]): Snapshot => ({
  ...snapshot,
  physicalPoints: policies.map((_, index) => ({
    id: `output-${index + 1}`,
    hardwareProfile: '751-9301',
    channel: index,
  })),
  logicalChannels: policies.map((disconnectPolicy, index) => ({
    ...snapshot.logicalChannels[0],
    id: index ? `load-${index + 1}` : 'load',
    physicalPointId: `output-${index + 1}`,
    disconnectPolicy,
  })),
});

describe('WagoRuntime startup and connection policy', () => {
  let transport: TestTransport;

  let device: MemoryDeviceAdapter;

  let runtime: WagoRuntime;

  beforeEach(async () => {
    ({ transport, device, runtime } = await createRuntimeFixture());
  });

  it.each([
    { disconnectPolicy: { mode: 'immediate' as const }, atOnce: false, later: false },
    { disconnectPolicy: { mode: 'hold' as const }, atOnce: true, later: true },
    { disconnectPolicy: { mode: 'watchdog' as const, timeoutMs: 100 }, atOnce: true, later: false },
  ])(
    'applies the $disconnectPolicy.mode disconnect value, and rejects work, once another image is required',
    async ({ disconnectPolicy, atOnce, later }) => {
      jest.useFakeTimers();
      try {
        const configured = { ...snapshot, logicalChannels: [{ ...snapshot.logicalChannels[0], disconnectPolicy }] };
        await transport.send(desired, {
          protocolVersion: 1,
          revision: 1,
          contentHash: hash(configured),
          snapshot: configured,
        });
        await transport.send(commands, validCommand());
        expect(await device.read(snapshot.physicalPoints[0])).toBe(true);
        await transport.send(desired, { runtimeImageId: `sha256:${'b'.repeat(64)}` });
        expect(await device.read(snapshot.physicalPoints[0])).toBe(atOnce);
        await jest.advanceTimersByTimeAsync(100);
        expect(await device.read(snapshot.physicalPoints[0])).toBe(later);
        await transport.send(commands, validCommand({ id: 'during-update' }));
        expect(await device.read(snapshot.physicalPoints[0])).toBe(later);
        expect(transport.published).toContainEqual(
          expect.objectContaining({
            payload: expect.objectContaining({ id: 'during-update', status: 'rejected', code: 'runtime_update' }),
          }),
        );
        await runtime.publishHeartbeat();
        expect(transport.published.filter((item) => item.topic.endsWith('/state')).at(-1)?.payload).toEqual(
          expect.objectContaining({ readiness: expect.objectContaining({ ready: false, runtimeUpdate: true }) }),
        );
      } finally {
        jest.useRealTimers();
      }
    },
  );

  it('ends a running pulse and manual ownership at switch-over, even for a hold output', async () => {
    const pulsed = {
      ...pulsedSnapshot,
      logicalChannels: [
        {
          ...pulsedSnapshot.logicalChannels[0],
          pulse: { durationMs: 60_000 },
          disconnectPolicy: { mode: 'hold' as const },
        },
      ],
    };
    await transport.send(desired, { protocolVersion: 1, revision: 1, contentHash: hash(pulsed), snapshot: pulsed });
    await transport.send(commands, validCommand({ action: 'pulse', value: undefined, source: 'manual' }));
    expect(await device.read(snapshot.physicalPoints[0])).toBe(true);
    await transport.send(desired, { runtimeImageId: `sha256:${'b'.repeat(64)}` });
    expect(await device.read(snapshot.physicalPoints[0])).toBe(false);
    expect(Reflect.get(runtime, 'state').manualOutputChannelIds).toEqual([]);
  });

  it('skips a configuration queued behind a slow apply once a runtime update is required', async () => {
    const store = (Reflect.get(runtime, 'options') as { store: JsonStateStore }).store;
    const save = store.save.bind(store);
    let release!: () => void;
    let saving!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const reachedSave = new Promise<void>((resolve) => (saving = resolve));
    jest.spyOn(store, 'save').mockImplementationOnce(async (state) => {
      saving();
      await gate;
      return save(state);
    });
    const queuedSnapshot = {
      ...snapshot,
      logicalChannels: [{ ...snapshot.logicalChannels[0], disconnectPolicy: { mode: 'hold' as const } }],
    };
    const slow = transport.send(desired, { protocolVersion: 1, revision: 1, contentHash: hash(snapshot), snapshot });
    await reachedSave;
    const queued = transport.send(desired, {
      protocolVersion: 1,
      revision: 2,
      contentHash: hash(queuedSnapshot),
      snapshot: queuedSnapshot,
    });
    const update = transport.send(desired, { runtimeImageId: `sha256:${'b'.repeat(64)}` });
    release();
    await Promise.all([slow, queued, update]);
    expect(Reflect.get(runtime, 'state').accepted?.revision).toBe(1);
    expect(Reflect.get(runtime, 'runtimeUpdateRequired')).toBe(true);
  });

  describe('a managed runtime whose image the server has not confirmed', () => {
    const imageId = `sha256:${'a'.repeat(64)}`;
    const start = async (
      disconnectPolicy: DisconnectPolicy | DisconnectPolicy[],
      outage?: number,
      boot = () => runtime.start(),
    ) => {
      const store = new JsonStateStore(`/tmp/wago-policy-${Date.now()}-${Math.random()}.json`);
      const configured = outputsWith(...[disconnectPolicy].flat());
      await store.save({
        accepted: { revision: 1, contentHash: hash(configured), snapshot: configured },
        outputs: Object.fromEntries(configured.logicalChannels.map((channel) => [channel.id, true])),
        commandIds: [],
        ...(outage === undefined ? {} : { outageStartedAt: outage }),
      });
      // The register keeps its value while one runtime container replaces another.
      for (const point of configured.physicalPoints) await device.write(point, true);
      runtime = new WagoRuntime({
        hardwareId: 'cc100-1',
        prefix: 'attraccess/wago',
        pairingCode: '482931',
        runtimeImageId: imageId,
        store,
        transport,
        device,
      });
      const writes = jest.spyOn(device, 'write');
      await boot();
      return { store, writes };
    };
    const token = () =>
      (
        transport.published.filter((item) => item.topic.endsWith('/heartbeat')).at(-1)?.payload as {
          runtimePolicyToken: string;
        }
      ).runtimePolicyToken;
    const confirm = (runtimePolicyToken = token()) =>
      transport.send(desired, { runtimeImageId: imageId, runtimePolicyToken });
    const output = (channel = 0) => device.read({ ...snapshot.physicalPoints[0], channel });

    afterEach(() => jest.useRealTimers());

    it('switches an immediate output off at startup and never switches an output on by itself', async () => {
      const { writes } = await start({ mode: 'immediate' });
      expect(await output()).toBe(false);
      await confirm();
      expect(writes.mock.calls.filter(([, value]) => value)).toEqual([]);
    });

    it('never switches on a watchdog output whose timer switched it off before the confirmation', async () => {
      jest.useFakeTimers();
      const { writes } = await start({ mode: 'watchdog', timeoutMs: 100 });
      await runtime.setConnected(true);
      await jest.advanceTimersByTimeAsync(100);
      expect(await output()).toBe(false);
      await confirm();
      await runtime.publishHeartbeat();
      expect(await output()).toBe(false);
      expect(writes.mock.calls.filter(([, value]) => value)).toEqual([]);
    });

    it('keeps a hold output untouched through startup, disconnect and reconnect', async () => {
      const { writes } = await start({ mode: 'hold' });
      await runtime.setConnected(false);
      await runtime.setConnected(true);
      expect(await output()).toBe(true);
      expect(writes).not.toHaveBeenCalled();
    });

    it('switches a watchdog output off when no confirmation arrives within the timeout', async () => {
      jest.useFakeTimers();
      await start({ mode: 'watchdog', timeoutMs: 100 });
      // A broker connection alone does not end the outage.
      await runtime.setConnected(true);
      await jest.advanceTimersByTimeAsync(99);
      expect(await output()).toBe(true);
      await jest.advanceTimersByTimeAsync(1);
      expect(await output()).toBe(false);
    });

    it('cancels the watchdog on confirmation and restarts it for the next outage', async () => {
      jest.useFakeTimers();
      const { store } = await start({ mode: 'watchdog', timeoutMs: 100 });
      await confirm();
      await jest.advanceTimersByTimeAsync(500);
      expect(await output()).toBe(true);
      expect((await store.load()).outageStartedAt).toBeUndefined();
      await runtime.setConnected(false);
      await jest.advanceTimersByTimeAsync(99);
      expect(await output()).toBe(true);
      await jest.advanceTimersByTimeAsync(1);
      expect(await output()).toBe(false);
    });

    it('persists the outage start and switches immediate outputs off before a stopped process ends', async () => {
      const { store } = await start([{ mode: 'watchdog', timeoutMs: 60_000 }, { mode: 'immediate' }]);
      await confirm();
      await transport.send(commands, validCommand({ id: 'immediate-on', channelId: 'load-2' }));
      expect(await output(1)).toBe(true);
      const save = store.save.bind(store);
      jest.spyOn(store, 'save').mockImplementation(async (state) => {
        // A slow state volume must not let the process end first.
        await new Promise((resolve) => setTimeout(resolve, 20));
        return save(state);
      });
      let atEnd: { outageStartedAt?: number; watchdog: unknown; immediate: unknown } | undefined;
      await shutdownRuntime(
        () => runtime.setConnected(false),
        async () => {
          atEnd = {
            outageStartedAt: (await store.load()).outageStartedAt,
            watchdog: await output(0),
            immediate: await output(1),
          };
        },
        (error) => {
          throw error;
        },
      );
      expect(atEnd).toEqual({ outageStartedAt: expect.any(Number), watchdog: true, immediate: false });
    });

    it('switches every output off, whatever its policy, before a removed process ends, and keeps them off', async () => {
      jest.useFakeTimers();
      await start([{ mode: 'immediate' }, { mode: 'hold' }, { mode: 'watchdog', timeoutMs: 60_000 }]);
      await confirm();
      await transport.send(commands, validCommand({ id: 'immediate-on' }));
      expect([await output(0), await output(1), await output(2)]).toEqual([true, true, true]);
      let atEnd: unknown[] = [];
      await shutdownRuntime(
        () => runtime.decommission(),
        async () => {
          atEnd = [await output(0), await output(1), await output(2)];
        },
        (error) => {
          throw error;
        },
      );
      expect(atEnd).toEqual([false, false, false]);
      // Nothing switches an output on again while the process ends: no confirmation, command or reconnect.
      await confirm();
      await runtime.setConnected(true);
      await transport.send(commands, validCommand({ id: 'after-removal', channelId: 'load-2' }));
      await jest.advanceTimersByTimeAsync(60_000);
      expect([await output(0), await output(1), await output(2)]).toEqual([false, false, false]);
      expect(transport.published).toContainEqual(
        expect.objectContaining({ payload: expect.objectContaining({ id: 'after-removal', code: 'runtime_update' }) }),
      );
    });

    it('keeps the watchdog deadline of an outage that began before the process was replaced', async () => {
      jest.useFakeTimers();
      await start({ mode: 'watchdog', timeoutMs: 1000 }, Date.now() - 900);
      await jest.advanceTimersByTimeAsync(99);
      expect(await output()).toBe(true);
      await jest.advanceTimersByTimeAsync(1);
      expect(await output()).toBe(false);
    });

    // The broker may be unreachable when the process is replaced: no connection and no `start` yet.
    it('enforces the policies of a restarted process before it ever reaches the broker', async () => {
      jest.useFakeTimers();
      await start({ mode: 'watchdog', timeoutMs: 1000 }, Date.now() - 900, () => runtime.restore());
      await jest.advanceTimersByTimeAsync(99);
      expect(await output()).toBe(true);
      await jest.advanceTimersByTimeAsync(1);
      expect(await output()).toBe(false);
    });

    it('does not restart a running watchdog when the connection starts after the restore', async () => {
      jest.useFakeTimers();
      await start({ mode: 'watchdog', timeoutMs: 100 }, undefined, async () => {
        await Promise.all([runtime.restore(), runtime.restore()]);
        await jest.advanceTimersByTimeAsync(60);
        await runtime.start();
      });
      await jest.advanceTimersByTimeAsync(40);
      expect(await output()).toBe(false);
    });

    it('refuses commands until confirmed, rejecting a confirmation of an earlier connection', async () => {
      await start({ mode: 'hold' });
      await device.write(snapshot.physicalPoints[0], false);
      await confirm('old-connection');
      await transport.send(commands, validCommand());
      expect(await output()).toBe(false);
      const firstToken = token();
      await confirm(firstToken);
      await transport.send(commands, validCommand({ id: 'confirmed' }));
      expect(await output()).toBe(true);
      await runtime.setConnected(false);
      expect(await output()).toBe(true);
      await runtime.setConnected(true);
      await new Promise(setImmediate);
      await runtime.publishHeartbeat();
      await confirm(firstToken);
      await transport.send(commands, validCommand({ id: 'stale-policy', value: false }));
      expect(await output()).toBe(true);
      expect(token()).not.toBe(firstToken);
      await confirm();
      await transport.send(commands, validCommand({ id: 'reconnected', value: false }));
      expect(await output()).toBe(false);
    });
  });

  it('gives up a failed startup shutoff once the server confirms the image, keeping that approval', async () => {
    const imageId = `sha256:${'a'.repeat(64)}`;
    const store = new JsonStateStore(`/tmp/wago-policy-retry-${Date.now()}-${Math.random()}.json`);
    await store.save({
      accepted: { revision: 1, contentHash: hash(snapshot), snapshot },
      outputs: { load: true },
      commandIds: [],
    });
    await device.write(snapshot.physicalPoints[0], true);
    const write = device.write.bind(device);
    let shutdownAvailable = false;
    jest.spyOn(device, 'write').mockImplementation(async (point, value) => {
      if (!value && !shutdownAvailable) throw new Error('shutdown unavailable');
      await write(point, value);
    });
    runtime = new WagoRuntime({
      hardwareId: 'cc100-1',
      prefix: 'attraccess/wago',
      pairingCode: '482931',
      runtimeImageId: imageId,
      store,
      transport: transport,
      device: device,
    });
    await runtime.start();
    const heartbeat = transport.published.filter((item) => item.topic.endsWith('/heartbeat')).at(-1)?.payload as {
      runtimePolicyToken: string;
    };
    await transport.send(desired, {
      runtimeImageId: imageId,
      runtimePolicyToken: heartbeat.runtimePolicyToken,
    });
    // The confirmation retried the shutoff once more; the server is in charge again and sees the output still on.
    expect(await device.read(snapshot.physicalPoints[0])).toBe(true);
    expect(Reflect.get(runtime, 'runtimeUpdateRequired')).toBe(false);
    await runtime.publishHeartbeat();
    expect(transport.published.filter((item) => item.topic.endsWith('/state')).at(-1)?.payload).toEqual(
      expect.objectContaining({ readiness: expect.objectContaining({ ready: true }) }),
    );
    await transport.send(commands, validCommand({ id: 'server-in-charge' }));
    expect(transport.published).toContainEqual(
      expect.objectContaining({ payload: expect.objectContaining({ id: 'server-in-charge', status: 'accepted' }) }),
    );
    shutdownAvailable = true;
    await transport.send(commands, validCommand({ id: 'server-shutoff', value: false }));
    expect(await device.read(snapshot.physicalPoints[0])).toBe(false);
  });

  it('blocks configuration and commands while a shutoff fails during an outage, but not once the link is back', async () => {
    await transport.send(desired, { protocolVersion: 1, revision: 1, contentHash: hash(snapshot), snapshot });
    await transport.send(commands, validCommand());
    const write = device.write.bind(device);
    let slaveAnswers = false;
    jest.spyOn(device, 'write').mockImplementation(async (point, value) => {
      if (!value && !slaveAnswers) throw new Error('Modbus slave does not answer');
      await write(point, value);
    });
    const revision2 = outputsWith({ mode: 'immediate' }, { mode: 'hold' });

    await runtime.setConnected(false);
    await transport.send(desired, {
      protocolVersion: 1,
      revision: 2,
      contentHash: hash(revision2),
      snapshot: revision2,
    });
    await transport.send(commands, validCommand({ id: 'during-outage', channelId: 'load', value: true }));
    expect(Reflect.get(runtime, 'state').accepted?.revision).toBe(1);
    expect(transport.published).toContainEqual(
      expect.objectContaining({ payload: expect.objectContaining({ id: 'during-outage', code: 'runtime_update' }) }),
    );

    await runtime.setConnected(true);
    await transport.send(desired, {
      protocolVersion: 1,
      revision: 2,
      contentHash: hash(revision2),
      snapshot: revision2,
    });
    expect(Reflect.get(runtime, 'state').accepted?.revision).toBe(2);
    slaveAnswers = true;
    await transport.send(commands, validCommand({ id: 'reconnected', expectedConfigurationRevision: 2, value: false }));
    expect(await device.read(snapshot.physicalPoints[0])).toBe(false);
  });

  it('publishes the required retained discovery announcement and persists a valid claim', async () => {
    await runtime.publishDiscoveryAnnouncement(1);
    expect(transport.published).toContainEqual({
      topic: 'attraccess/wago/discovery/cc100-1',
      payload: expect.objectContaining({
        hardwareId: 'cc100-1',
        pairingCode: '482931',
        enrollmentSecret: 'enrollment-secret',
        protocolVersion: '1.0.0',
        runtimeVersion,
        capabilities: expect.arrayContaining(['claim', 'heartbeat', 'configuration-v1']),
        sequence: expect.any(Number),
      }),
      retain: true,
    });
    await expect(
      runtime.receiveDiscoveryClaim(
        Buffer.from(
          '{"username":"controller","password":"secret","configuration":{"namespace":"customer/wago"},"acknowledgementToken":"claim-token"}',
        ),
      ),
    ).resolves.toEqual({ username: 'controller', password: 'secret', prefix: 'customer/wago' });
    expect(transport.published).toContainEqual({
      topic: 'attraccess/wago/discovery/cc100-1/claim/ack',
      payload: { acknowledgementToken: 'claim-token' },
      retain: undefined,
    });
    await expect(runtime.receiveDiscoveryClaim(Buffer.from('{"username":"controller"}'))).resolves.toBeUndefined();
  });

  it('preserves persisted runtime state when receiving a discovery claim before startup', async () => {
    const store = new JsonStateStore(`/tmp/wago-runtime-${Date.now()}-${Math.random()}.json`);
    await store.save({
      accepted: { revision: 3, contentHash: hash(snapshot), snapshot: snapshot },
      outputs: { load: true },
      commandIds: ['command-1'],
    });
    const discoveryRuntime = new WagoRuntime({
      hardwareId: 'cc100-1',
      prefix: 'attraccess/wago',
      pairingCode: '482931',
      enrollmentSecret: 'enrollment-secret',
      store,
      transport: transport,
      device: device,
    });

    await discoveryRuntime.receiveDiscoveryClaim(Buffer.from('{"username":"controller","password":"secret"}'));

    await expect(store.load()).resolves.toEqual({
      accepted: { revision: 3, contentHash: hash(snapshot), snapshot: snapshot },
      outputs: { load: true },
      commandIds: ['command-1'],
      commandExpiries: {},
      credentials: { username: 'controller', password: 'secret' },
    });
  });

  it('includes the pairing code in the backend-compatible heartbeat', async () => {
    await runtime.publishHeartbeat();
    expect(transport.published).toContainEqual(
      expect.objectContaining({
        topic: 'attraccess/wago/v1/controllers/cc100-1/heartbeat',
        payload: expect.objectContaining({
          hardwareId: 'cc100-1',
          pairingCode: '482931',
          protocolVersion: '1.0.0',
          runtimeVersion,
        }),
      }),
    );
  });

  it('reports its launch image identity through a non-retained permanent heartbeat', async () => {
    const runtimeImageId = `sha256:${'a'.repeat(64)}`;
    const identified = new WagoRuntime({
      hardwareId: 'cc100-1',
      prefix: 'attraccess/wago',
      pairingCode: '482931',
      runtimeImageId,
      store: { load: async () => ({ outputs: {}, commandIds: [] }), save: async () => undefined },
      transport: transport,
      device: device,
    });
    await identified.start();
    expect(transport.published).toContainEqual(
      expect.objectContaining({
        topic: 'attraccess/wago/v1/controllers/cc100-1/heartbeat',
        payload: expect.objectContaining({ runtimeImageId }),
        retain: undefined,
      }),
    );
  });

  it('activates disconnect handling before a stalled initial canonical heartbeat', async () => {
    const store = new JsonStateStore(`/tmp/wago-runtime-${Date.now()}-${Math.random()}.json`);
    await store.save({
      accepted: { revision: 1, contentHash: hash(snapshot), snapshot: snapshot },
      outputs: { load: true },
      commandIds: [],
    });
    device.values.set('751-9301:0', true);
    let activated!: () => void;
    const ready = new Promise<void>((resolve) => {
      activated = resolve;
    });
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const publish = transport.publish.bind(transport);
    jest.spyOn(transport, 'publish').mockImplementation(async (topic, payload, options) => {
      await publish(topic, payload, options);
      if (topic.endsWith('/heartbeat')) await held;
    });
    runtime = new WagoRuntime({
      hardwareId: 'cc100-1',
      prefix: 'attraccess/wago',
      pairingCode: '482931',
      store,
      transport: transport,
      device: device,
    });
    const starting = runtime.start(async () => {
      activated();
    });
    await ready;
    await runtime.setConnected(false);
    expect(device.values.get('751-9301:0')).toBe(false);
    expect(transport.published).toContainEqual(
      expect.objectContaining({
        topic: 'attraccess/wago/v1/controllers/cc100-1/heartbeat',
        payload: expect.objectContaining({ timestamp: expect.any(String), streamId: expect.any(String), sequence: 1 }),
      }),
    );
    release();
    await starting;
  });

  it('retries interrupted startup without reloading state or duplicating established subscriptions', async () => {
    const subscribe = jest.spyOn(transport, 'subscribe');
    subscribe.mockImplementationOnce(async (topic, listener) => {
      transport.listeners.set(topic, listener);
    });
    subscribe.mockRejectedValueOnce(new Error('MQTT subscribe acknowledgment timed out'));
    const load = jest.fn(async () => ({ outputs: {}, commandIds: [] }));
    runtime = new WagoRuntime({
      hardwareId: 'cc100-1',
      prefix: 'attraccess/wago',
      pairingCode: '482931',
      store: { load, save: async () => undefined },
      transport: transport,
      device: device,
    });
    await expect(runtime.start()).rejects.toThrow('timed out');
    await runtime.start();
    expect(load).toHaveBeenCalledTimes(1);
    expect(subscribe.mock.calls.map(([topic]) => topic)).toEqual([desired, commands, commands]);
  });

  it('starts when reserving initial state telemetry fails', async () => {
    const store = new JsonStateStore(`/tmp/wago-runtime-${Date.now()}-${Math.random()}.json`);
    await store.save({
      accepted: { revision: 1, contentHash: hash(snapshot), snapshot: snapshot },
      outputs: { load: true },
      commandIds: [],
    });
    const save = jest.spyOn(store, 'save').mockRejectedValueOnce(new Error('disk full'));
    runtime = new WagoRuntime({
      hardwareId: 'cc100-1',
      prefix: 'attraccess/wago',
      pairingCode: '482931',
      store,
      transport: transport,
      device: device,
    });

    await expect(runtime.start()).resolves.toBeUndefined();
    await new Promise<void>((resolve) => setImmediate(resolve));
    await expect(runtime.setConnected(false)).resolves.toBeUndefined();

    expect(save).toHaveBeenCalled();
    expect(device.values.get('751-9301:0')).toBe(false);
  });

  it('does not postpone a watchdog shutdown for repeated disconnect notifications', async () => {
    jest.useFakeTimers();
    try {
      const watchdogSnapshot: Snapshot = {
        ...snapshot,
        logicalChannels: [{ ...snapshot.logicalChannels[0], disconnectPolicy: { mode: 'watchdog', timeoutMs: 100 } }],
      };
      await transport.send(desired, {
        protocolVersion: 1,
        revision: 1,
        contentHash: hash(watchdogSnapshot),
        snapshot: watchdogSnapshot,
      });
      await transport.send(commands, validCommand({ id: 'command-1', channelId: 'load', action: 'set', value: true }));

      await runtime.setConnected(false);
      await jest.advanceTimersByTimeAsync(90);
      await runtime.setConnected(false);
      await jest.advanceTimersByTimeAsync(10);

      expect(device.values.get('751-9301:0')).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it('cancels a pending watchdog shutdown when reconnecting', async () => {
    jest.useFakeTimers();
    try {
      const watchdogSnapshot: Snapshot = {
        ...snapshot,
        logicalChannels: [{ ...snapshot.logicalChannels[0], disconnectPolicy: { mode: 'watchdog', timeoutMs: 100 } }],
      };
      await transport.send(desired, {
        protocolVersion: 1,
        revision: 1,
        contentHash: hash(watchdogSnapshot),
        snapshot: watchdogSnapshot,
      });
      await transport.send(commands, validCommand({ id: 'command-1', channelId: 'load', action: 'set', value: true }));

      await runtime.setConnected(false);
      await runtime.setConnected(true);
      await jest.advanceTimersByTimeAsync(100);

      expect(device.values.get('751-9301:0')).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  it('retries the aggregate immediate shutdown state after a state-store failure', async () => {
    const twoOutputs: Snapshot = {
      ...snapshot,
      physicalPoints: [...snapshot.physicalPoints, { id: 'output-2', hardwareProfile: '751-9301', channel: 1 }],
      logicalChannels: [
        ...snapshot.logicalChannels,
        {
          ...snapshot.logicalChannels[0],
          id: 'load-2',
          physicalPointId: 'output-2',
        },
      ],
    };
    const store = new JsonStateStore(`/tmp/wago-runtime-${Date.now()}-${Math.random()}.json`);
    runtime = new WagoRuntime({
      hardwareId: 'cc100-1',
      prefix: 'attraccess/wago',
      pairingCode: '482931',
      store,
      transport: transport,
      device: device,
    });
    await runtime.start();
    await transport.send(desired, {
      protocolVersion: 1,
      revision: 1,
      contentHash: hash(twoOutputs),
      snapshot: twoOutputs,
    });
    await transport.send(commands, validCommand());
    await transport.send(commands, validCommand({ id: 'command-2', channelId: 'load-2' }));
    const persist = store.save.bind(store);
    jest.spyOn(store, 'save').mockImplementationOnce(persist).mockRejectedValueOnce(new Error('disk full'));

    await expect(runtime.setConnected(false)).resolves.toBeUndefined();

    expect(device.values.get('751-9301:0')).toBe(false);
    expect(device.values.get('751-9301:1')).toBe(false);
    await expect(store.load()).resolves.toEqual(expect.objectContaining({ outputs: { load: false, 'load-2': false } }));
  });
});
