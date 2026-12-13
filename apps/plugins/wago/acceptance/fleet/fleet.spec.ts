import { controllerRow, revisionRow } from '../../backend/rows.test-utils';
import { createWagoTestStorage } from '../../backend/storage/testing';
/* eslint-disable @nx/enforce-module-boundaries -- Acceptance deliberately connects the standalone runtime, plugin and the host's real device services. */
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import 'reflect-metadata';
import { parseOperationalMessage } from '../../backend/protocol';
import { hash, JsonStateStore, WagoRuntime, type Transport } from '../../cc100-runtime/src/runtime';
import {
  FleetFixtureState,
  base,
  delay,
  eventually,
  hardwareId,
  prefix,
  required,
  prepareFleetHardware,
} from './fixture.test-utils';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { connectAsync } from 'mqtt';
import { DeviceFlowRig } from '../../../../api/src/devices/testing/device-flow-rig.test-fixture';
import { WagoControllersDirectory } from '../../backend/devices/controllers-directory';
import { WagoDeviceProvider } from '../../backend/devices/device-provider.service';
import { WagoLiveState } from '../../backend/devices/live/live-state.service';
import { WagoDiagnosticsService } from '../../backend/diagnostics/service';
import { hostDataWithFlows } from '../../backend/persistence.test-utils';
import { WagoService } from '../../backend/controllers/service';
import { Cc100OnboardIoAdapter } from '../../cc100-runtime/src/io/adapters';
import { ModbusDeviceRouter } from '../../cc100-runtime/src/modbus/routing/adapter';

describe('production fleet acceptance — RabbitMQ / packed-register / Modbus TCP fixtures, NOT hardware qualification', () => {
  const state = new FleetFixtureState();
  beforeAll(async () => {
    const url = await prepareFleetHardware(state);
    state.storage = createWagoTestStorage();
    const now = new Date().toISOString();
    const controller = await state.storage.tables.controllers.insert(
      controllerRow({
        hardwareId,
        trustState: 'claimed',
        name: 'Fixture',
        mqttServerId: 1,
        pairingCodeHash: 'fixture',
        lastHeartbeatAt: now,
        lastSeenAt: now,
        createdAt: now,
        updatedAt: now,
      }),
    );
    state.controllerId = controller.id;
    await state.storage.tables.settings.insert({ id: 1, defaultMqttServerId: 1, operationalPrefix: prefix });
    await state.storage.tables.configurationRevisions.insert(
      revisionRow({
        controllerId: state.controllerId,
        revision: 1,
        contentHash: hash(state.snapshot),
        snapshot: JSON.stringify(state.snapshot),
        state: 'applied',
        publishedAt: now,
      }),
    );
    const mqttOptions = {
      username: 'fixture',
      password: process.env.WAGO_FLEET_MQTT_PASSWORD,
      reconnectPeriod: 0,
      connectTimeout: 5000,
    };
    state.deviceClient = await connectAsync(url, { ...mqttOptions, clientId: `device-${randomUUID()}` });
    state.backendClient = await connectAsync(url, { ...mqttOptions, clientId: `backend-${randomUUID()}` });
    state.observer = await connectAsync(url, { ...mqttOptions, clientId: `observer-${randomUUID()}` });
    for (const client of [state.deviceClient, state.backendClient, state.observer])
      client.on('error', (error) => state.errors.push(error));
    state.observer.on('message', (topic, payload) =>
      state.messages.push({ topic, payload, body: JSON.parse(payload.toString()) }),
    );
    await state.observer.subscribeAsync(`${base}/#`, { qos: 1 });
    const context = {
      storage: state.storage.storage,
      persistence: state.storage.persistence,
      hostData: hostDataWithFlows(async () => []),
      logger: { warn: (message: string) => state.warnings.push(message) },
      mqtt: {
        publish: async (_server, topic, payload, options) => {
          await state.backendClient.publishAsync(topic, payload, options);
        },
        subscribe: async (_server, filter, listener) => {
          const handler = (topic: string, payload: Buffer, packet) => {
            const parts = topic.split('/');
            if (
              filter
                .split('/')
                .every((part: string, index: number) => part === '#' || part === '+' || part === parts[index])
            )
              Promise.resolve(listener({ topic, payload, retain: packet.retain }))
                .then(() => {
                  // Record processing only after the real backend callback returns.
                  if (topic === `${base}/acknowledgements`)
                    state.processedAcknowledgements.add(JSON.parse(payload.toString()).id);
                })
                .catch((error) => state.errors.push(error));
          };
          state.backendClient.on('message', handler);
          await state.backendClient.subscribeAsync(filter, { qos: 1 });
          return { unsubscribe: () => state.backendClient.off('message', handler) };
        },
      },
      devices: { register: (provider) => state.rig.offer('wago', provider) },
    } as unknown as PluginContext;
    state.backend = new WagoService(context);
    state.live = new WagoLiveState(context, state.backend);
    const diagnostics = new WagoDiagnosticsService(context, state.backend);
    const directory = new WagoControllersDirectory(context, state.backend, state.live, diagnostics);
    state.provider = new WagoDeviceProvider(context, state.backend, state.live, directory);
    // Only the saved flows are a fixture. Start, read, wait, command and acknowledgement are real.
    state.rig = new DeviceFlowRig();
    await state.backend.onApplicationBootstrap();
    await state.live.onModuleInit();
    await state.provider.onModuleInit();
    await state.rig.start();
    const transport: Transport = {
      publish: async (topic, payload, options) => {
        const publish = async () => {
          await state.deviceClient.publishAsync(topic, JSON.stringify(payload), {
            qos: 1,
            retain: options?.retain ?? false,
          });
        };
        if (state.holdAcknowledgement && topic.endsWith('/acknowledgements')) {
          await new Promise<void>((resolve, reject) => {
            state.heldAcknowledgement = {
              topic,
              payload,
              release: async () => {
                try {
                  await publish();
                  resolve();
                } catch (error) {
                  reject(error);
                }
              },
            };
          });
        } else await publish();
      },
      subscribe: async (topic, listener) => {
        state.deviceClient.on('message', (received, payload) => {
          if (received === topic)
            Promise.resolve(listener(payload, { release: () => undefined })).catch((error) => state.errors.push(error));
        });
        await state.deviceClient.subscribeAsync(topic, { qos: 1 });
      },
    };
    const store = new JsonStateStore(state.statePath);
    await store.save({
      accepted: { revision: 1, contentHash: hash(state.snapshot), snapshot: state.snapshot },
      outputs: {},
      commandIds: [],
    });
    state.runtime = new WagoRuntime({
      hardwareId,
      prefix,
      pairingCode: 'fixture-only',
      store,
      transport,
      device: new ModbusDeviceRouter(new Cc100OnboardIoAdapter({ input: state.din, output: state.dout })),
    });
    await state.runtime.start();
    await eventually(() => expect(state.known('input')).toMatchObject({ available: true, value: false }));
  });

  afterAll(async () => {
    state.holdAcknowledgement = false;
    await state.heldAcknowledgement?.release();
    await state.rig?.stop();
    state.provider?.onModuleDestroy();
    state.live?.onModuleDestroy();
    state.backend?.onModuleDestroy();
    await Promise.all(
      [state.deviceClient, state.backendClient, state.observer].filter(Boolean).map((client) => client.endAsync(true)),
    );
    for (const socket of state.sockets) socket.destroy();
    if (state.server) await new Promise<void>((resolve) => state.server.close(() => resolve()));
    jest.restoreAllMocks();
  });
  it('routes canonical DI1 through the device nodes and waits for the correlated production acknowledgement', async () => {
    await state.flow('input', { part: 'input', state: 'input' }, { equals: 'true' }, 'input-load');
    state.holdAcknowledgement = true;
    await writeFile(state.din, '1');
    await state.runtime.pollInputs();
    await eventually(() => expect(state.heldAcknowledgement).toBeDefined());
    const command = required(state.wire('commands').at(-1));
    expect(command.body).toMatchObject({ channelId: 'input-load', value: true, expectedConfigurationRevision: 1 });
    expect(Date.parse(command.body.expiresAt)).toBeGreaterThan(Date.now());
    expect((required(state.heldAcknowledgement).payload as Record<string, unknown>).id).toBe(command.body.id);
    expect(await readFile(state.dout, 'utf8')).toBe('9');
    expect(state.completed('input', 'read').at(-1)).toMatchObject({ value: true, available: true });
    expect(state.completed('input', 'wait').at(-1)).toMatchObject({ outcome: 'matched', value: true });
    expect(state.completed('input', 'control')).toHaveLength(0);
    // A wrong ID traverses RabbitMQ/backend but must not finish the command node.
    const wrongId = randomUUID();
    await state.observer.publishAsync(
      `${base}/acknowledgements`,
      JSON.stringify({ ...(required(state.heldAcknowledgement).payload as object), id: wrongId }),
      { qos: 1 },
    );
    await eventually(() => expect(state.processedAcknowledgements.has(wrongId)).toBe(true));
    // Drain promise continuations from the processed acknowledgement, including
    // the control step, without a timing-based negative assertion window.
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(state.completed('input', 'control')).toHaveLength(0);
    state.holdAcknowledgement = false;
    await required(state.heldAcknowledgement).release();
    state.heldAcknowledgement = undefined;
    await eventually(() => expect(state.completed('input', 'control').length).toBeGreaterThan(0));
    const stateMessage = required(state.wire('state').find((message) => message.body.inputs?.input === true));
    expect(parseOperationalMessage(prefix, stateMessage.topic, stateMessage.payload)).toMatchObject({
      hardwareId: hardwareId,
      message: { category: 'state', inputs: { input: true }, revision: 1, contentHash: hash(state.snapshot) },
    });
    expect(
      state
        .wire('acknowledgements')
        .some((message) => message.body.id === command.body.id && message.body.status === 'accepted'),
    ).toBe(true);
    expect(state.completed('input', 'control').at(-1)).toMatchObject({ outcome: 'confirmed' });
    await state.endFlows();
    expect(state.errors).toEqual([]);
  });

  it('acquires fractional Modbus power, reads then waits for it in real units, and writes DO2', async () => {
    const power = { part: 'power', state: 'measurement' };
    const reads = async (raw: number) => {
      state.modbusRaw = raw;
      await delay(110); // Cross the actual adapter poll interval, not a mocked clock.
      await state.runtime.publishMeasurements();
    };
    await state.flow('meter', power, { condition: 'equals', limit: 13.625 }, 'meter-load');
    await reads(12.375);
    const first = required(state.wire('measurements').at(-1));
    expect(first.body).toMatchObject({ channelId: 'power', value: 12375, unit: 'milliwatt', kind: 'live' });
    expect(parseOperationalMessage(prefix, first.topic, first.payload)).toMatchObject({
      hardwareId: hardwareId,
      message: { category: 'measurement', value: 12375, unit: 'milliwatt', kind: 'live' },
    });
    await eventually(() =>
      expect(state.known('power', 'measurement')).toMatchObject({ value: 12375, available: true }),
    );
    // The first value is the baseline; the next one starts the flow, which then waits for another.
    await reads(12.875);
    await eventually(() => expect(state.completed('meter', 'read')).toHaveLength(1));
    expect(state.completed('meter', 'start')[0]).toMatchObject({ value: 12.875, previousValue: 12.375 });
    expect(state.completed('meter', 'read')[0]).toMatchObject({ value: 12.875, unit: 'W', available: true });
    expect(state.completed('meter', 'wait')).toHaveLength(0);
    const before = state.wire('commands').length;
    expect(await readFile(state.dout, 'utf8')).toBe('9');
    await reads(13.625);
    await eventually(() => expect(state.completed('meter', 'control').length).toBeGreaterThan(0));
    expect(state.modbusRequests).toHaveLength(3);
    expect(required(state.wire('measurements').at(-1)).body).toMatchObject({
      value: 13625,
      unit: 'milliwatt',
      streamId: first.body.streamId,
    });
    expect(required(state.wire('measurements').at(-1)).body.sequence).toBeGreaterThan(first.body.sequence);
    expect(state.wire('commands').length).toBeGreaterThan(before);
    expect(await readFile(state.dout, 'utf8')).toBe('11'); // DO1 + DO2, preserving DO4.
    const command = required(state.wire('commands').find((message) => message.body.channelId === 'meter-load'));
    expect(
      state
        .wire('acknowledgements')
        .some((message) => message.body.id === command.body.id && message.body.status === 'accepted'),
    ).toBe(true);
    await state.endFlows();
    await eventually(() => expect(state.known('meter-load')).toMatchObject({ value: true, available: true }));
    expect(state.errors).toEqual([]);
  });

  it('rejects captured duplicate/out-of-order telemetry and deduplicates an actual command without rewriting its output', async () => {
    await delay(100); // Let already-running flows finish.
    const power = { part: 'power', state: 'measurement' };
    await state.flow('replay', power, { condition: 'equals', limit: 13.625 }, 'meter-load');
    const latest = required(state.live.read(state.query('power', 'measurement')));
    const measurements = state.wire('measurements');
    const starts = state.completed('replay', 'start').length;
    const commands = state.wire('commands').length;
    const warningsBefore = state.warnings.length;
    for (const message of [required(measurements.at(-1)), measurements[0]])
      await state.observer.publishAsync(message.topic, message.payload, { qos: 1 });
    await eventually(() =>
      expect(
        state.warnings.slice(warningsBefore).filter((message) => message.includes('duplicate or out-of-order')).length,
      ).toBeGreaterThanOrEqual(2),
    );
    expect(state.live.read(state.query('power', 'measurement'))).toBe(latest);
    expect(state.completed('replay', 'start')).toHaveLength(starts);
    expect(state.wire('commands')).toHaveLength(commands);
    await state.endFlows();
    const command = required(state.wire('commands').find((message) => message.body.channelId === 'meter-load'));
    // External fixture reset makes a repeated physical write observable.
    await writeFile(state.dout, '9');
    await state.observer.publishAsync(command.topic, command.payload, { qos: 1 });
    await eventually(() =>
      expect(
        state
          .wire('acknowledgements')
          .some((message) => message.body.id === command.body.id && message.body.status === 'duplicate'),
      ).toBe(true),
    );
    expect(await readFile(state.dout, 'utf8')).toBe('9');
    expect(JSON.parse(await readFile(state.statePath, 'utf8')).commandIds).toContain(command.body.id);
    expect(state.errors).toEqual([]);
  });

  it.each(['expired', 'wrong-revision'])(
    'rejects %s commands on the real runtime without changing packed output',
    async (reason) => {
      const command = {
        id: randomUUID(),
        channelId: 'meter-load',
        action: 'set',
        value: true,
        expectedConfigurationRevision: reason === 'wrong-revision' ? 2 : 1,
        expiresAt: new Date(Date.now() + (reason === 'expired' ? -1000 : 60_000)).toISOString(),
      };
      const before = await readFile(state.dout, 'utf8');
      await state.observer.publishAsync(`${base}/commands`, JSON.stringify(command), { qos: 1 });
      await eventually(() =>
        expect(
          state
            .wire('acknowledgements')
            .some((message) => message.body.id === command.id && message.body.status === 'rejected'),
        ).toBe(true),
      );
      expect(await readFile(state.dout, 'utf8')).toBe(before);
      expect(state.errors).toEqual([]);
    },
  );

  it('marks unchanged production samples stale and gives no value after their freshness window', async () => {
    const reading = { provider: 'wago', deviceId: String(state.controllerId), part: 'power', state: 'measurement' };
    await expect(state.rig.reads.read(reading)).resolves.toMatchObject({ available: true, value: 13.625 });
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 90_001);
    try {
      expect(state.known('power', 'measurement')).toMatchObject({
        available: false,
        stale: true,
        connectionStale: true,
      });
      await eventually(async () =>
        expect(await state.rig.reads.read(reading)).toMatchObject({ available: false, value: null, reason: 'stale' }),
      );
    } finally {
      clock.mockRestore();
    }
    expect(state.errors).toEqual([]);
  });
});
