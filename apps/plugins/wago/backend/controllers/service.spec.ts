import { PluginStorageUniqueViolation, type PluginContext } from '@attraccess/plugins-backend-sdk';
import type { WagoController } from './entity';
import type { WagoEnrollment } from './enrollment.entity';
import { controller, createWagoServiceFixture } from '../wago-service.test-fixture';
import { MqttSubscriptionError } from './model';
import { WagoService } from './service';

describe('WagoService connection monitoring', () => {
  const services: WagoService[] = [];

  afterEach(() => {
    services.splice(0).forEach((service) => service.onModuleDestroy());
  });

  function createService(
    controllers = [controller()],
    enrollments: WagoEnrollment[] = [],
    defaultMqttServerId: number | null = null,
  ) {
    return createWagoServiceFixture(services, controllers, enrollments, defaultMqttServerId);
  }

  it('lists an offline controller as stale after restarting runtime monitoring', async () => {
    const claimed = {
      ...controller(),
      trustState: 'claimed' as const,
      lastHeartbeatAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    };
    const { service } = await createService([claimed]);
    service.registerRuntimeStatusHandler(() => undefined);

    expect(service.isRuntimeUpdateRequired(claimed.id)).toBe(true);
    expect((await service.list())[0].connectivity).toBe('stale');

    await service.setRuntimePolicy(
      claimed.id,
      `sha256:${'a'.repeat(64)}`,
      `sha256:${'b'.repeat(64)}`,
      'connection-token',
    );
    expect(service.isRuntimeUpdateRequired(claimed.id)).toBe(true);
    expect((await service.list())[0].connectivity).toBe('stale');
  });

  it('subscribes a migrated controller directly without contacting its unreachable previous broker', async () => {
    const claimed = { ...controller(), trustState: 'claimed' as const, mqttServerId: 3 };
    const { service, context } = await createService([claimed], [], 2);
    const handlers = new Map<
      string,
      (message: { serverId: number; topic: string; payload: Buffer }) => Promise<void>
    >();
    jest.mocked(context.mqtt.subscribe).mockImplementation(async (serverId, topic, handler) => {
      if (serverId === 2) throw new Error('old-broker-unreachable');
      handlers.set(topic, handler as (message: { serverId: number; topic: string; payload: Buffer }) => Promise<void>);
      return { unsubscribe: jest.fn() };
    });
    const heartbeat = jest
      .spyOn(service as unknown as { onHeartbeat(id: string, payload: Buffer): Promise<void> }, 'onHeartbeat')
      .mockResolvedValue(undefined);
    await service.refreshNetworkConnection(1);
    expect(context.mqtt.subscribe).toHaveBeenCalledTimes(7);
    expect(jest.mocked(context.mqtt.subscribe).mock.calls.every(([serverId]) => serverId === 3)).toBe(true);
    const topic = 'attraccess/wago/v1/controllers/cc100-01/heartbeat',
      payload = Buffer.from('device-heartbeat');
    await handlers.get(topic)?.({ serverId: 2, topic, payload });
    expect(heartbeat).not.toHaveBeenCalled();
    await handlers.get(topic)?.({ serverId: 3, topic, payload });
    expect(heartbeat).toHaveBeenCalledWith('cc100-01', payload);
  });

  it('replays retained state after installing migrated subscriptions and routes live diagnostics', async () => {
    const claimed = { ...controller(), trustState: 'claimed' as const, mqttServerId: 3 };
    const { service, context } = await createService([claimed], [], 2);
    const root = 'attraccess/wago/v1/controllers/cc100-01';
    type Handler = (message: { serverId: number; topic: string; payload: Buffer }) => Promise<void>;
    const handlers = new Map<string, Handler>();
    const ingest = jest.spyOn(service.diagnostics, 'ingest').mockReturnValue(true);
    const internals = service as unknown as {
      enqueueConfigurationReport(id: number, payload: Buffer): void;
      onCommandAcknowledgement(id: number, payload: Buffer): void;
    };
    const report = jest.spyOn(internals, 'enqueueConfigurationReport').mockImplementation(() => undefined);
    const acknowledge = jest.spyOn(internals, 'onCommandAcknowledgement').mockImplementation(() => undefined);
    jest.mocked(context.mqtt.subscribe).mockImplementation(async (serverId, topic, handler) => {
      handlers.set(topic, handler as Handler);
      // Brokers replay retained messages before the full subscription set is installed.
      if (topic === `${root}/state`) {
        await (handler as Handler)({ serverId, topic, payload: Buffer.alloc(65_537) });
        await (handler as Handler)({ serverId, topic, payload: Buffer.from('retained state') });
      }
      if (topic === `${root}/faults`) await (handler as Handler)({ serverId, topic, payload: Buffer.from('early') });
      return { unsubscribe: jest.fn() };
    });

    await service.refreshNetworkConnection(1);
    expect(ingest.mock.calls).toEqual([[1, 'state', Buffer.from('retained state')]]);

    ingest.mockClear();
    const send = (suffix: string, payload: string, topic = `${root}/${suffix}`) =>
      handlers.get(`${root}/${suffix}`)?.({ serverId: 3, topic, payload: Buffer.from(payload) });
    await send('measurements', 'ignored', `${root}/state`);
    await send('measurements', 'meter');
    await send('configuration/reported', 'report');
    await send('acknowledgements', 'ack');
    expect(ingest.mock.calls).toEqual([
      [1, 'measurements', Buffer.from('meter')],
      [1, 'configuration/reported', Buffer.from('report')],
      [1, 'acknowledgements', Buffer.from('ack')],
    ]);
    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith(1, Buffer.from('report'));
    expect(acknowledge).toHaveBeenCalledTimes(1);
    expect(acknowledge).toHaveBeenCalledWith(1, Buffer.from('ack'));
  });

  it('releases partial migrated subscriptions when one subscription fails', async () => {
    const claimed = { ...controller(), trustState: 'claimed' as const, mqttServerId: 3 };
    const { service, context } = await createService([claimed], [], 2);
    const installed = { unsubscribe: jest.fn() };
    jest
      .mocked(context.mqtt.subscribe)
      .mockResolvedValueOnce(installed)
      .mockRejectedValueOnce(new Error('broker refused subscription'));

    await expect(service.refreshNetworkConnection(1)).rejects.toBeInstanceOf(MqttSubscriptionError);
    expect(installed.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('checks software after restarting runtime monitoring until the running image is confirmed', async () => {
    const claimed = {
      ...controller(),
      trustState: 'claimed' as const,
      lastHeartbeatAt: new Date().toISOString(),
    };
    const { service } = await createService([claimed]);
    service.registerRuntimeStatusHandler(() => undefined);

    expect(service.isRuntimeUpdateRequired(claimed.id)).toBe(true);
    expect((await service.list())[0].connectivity).toBe('runtime_check');

    const image = `sha256:${'a'.repeat(64)}`;
    await service.setRuntimePolicy(claimed.id, image, image, 'connection-token');
    expect(service.isRuntimeUpdateRequired(claimed.id)).toBe(false);
    expect((await service.list())[0].connectivity).toBe('online');
  });

  it('restores migrated controller subscriptions after API restart while the previous default broker is unreachable', async () => {
    const claimed = { ...controller(), trustState: 'claimed' as const, mqttServerId: 3 };
    const { service, context } = await createService([claimed], [], 2);
    const handlers = new Map<
      string,
      (message: { serverId: number; topic: string; payload: Buffer }) => Promise<void>
    >();
    jest.mocked(context.mqtt.subscribe).mockImplementation(async (serverId, topic, handler) => {
      if (serverId === 2) throw new Error('previous broker unreachable');
      handlers.set(topic, handler as (message: { serverId: number; topic: string; payload: Buffer }) => Promise<void>);
      return { unsubscribe: jest.fn() };
    });
    const heartbeat = jest
      .spyOn(service as unknown as { onHeartbeat(id: string, payload: Buffer): Promise<void> }, 'onHeartbeat')
      .mockResolvedValue(undefined);

    await service.onApplicationBootstrap();
    const topic = 'attraccess/wago/v1/controllers/cc100-01/heartbeat';
    await handlers.get(topic)?.({ serverId: 3, topic, payload: Buffer.from('fresh heartbeat') });

    expect(heartbeat).toHaveBeenCalledWith('cc100-01', Buffer.from('fresh heartbeat'));
    expect(handlers.size).toBe(7);
    expect(context.logger.warn).toHaveBeenCalledWith(expect.stringContaining('during startup'));
  });

  it('keeps the migrated broker active when an overlapping rebuild captured its previous association', async () => {
    const claimed = { ...controller(), trustState: 'claimed' as const };
    const { service, context, tables } = await createService([claimed], [], 2);
    const rebuild = (Reflect.get(service, 'subscribeConfiguredServers') as () => Promise<void>).bind(service);
    await rebuild();
    let finish!: () => void;
    const stale = { unsubscribe: jest.fn() },
      migrated = { unsubscribe: jest.fn() };
    jest.mocked(context.mqtt.subscribe).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(stale);
        }),
    );
    const overlapping = rebuild();
    await new Promise<void>((resolve) => setImmediate(resolve));
    let heartbeatHandler!: (message: { serverId: number; topic: string; payload: Buffer }) => Promise<void>;
    jest.mocked(context.mqtt.subscribe).mockImplementation(async (serverId, topic, handler) => {
      if (serverId === 3 && topic.endsWith('/heartbeat')) heartbeatHandler = handler as typeof heartbeatHandler;
      return serverId === 3 ? migrated : { unsubscribe: jest.fn() };
    });
    const heartbeat = jest
      .spyOn(service as unknown as { onHeartbeat(id: string, payload: Buffer): Promise<void> }, 'onHeartbeat')
      .mockResolvedValue(undefined);
    await tables.controllers.update({ id: 1 }, { mqttServerId: 3 });
    await service.refreshNetworkConnection(1);
    finish();
    await overlapping;
    await heartbeatHandler({
      serverId: 3,
      topic: 'attraccess/wago/v1/controllers/cc100-01/heartbeat',
      payload: Buffer.from('new connection'),
    });
    expect(stale.unsubscribe).toHaveBeenCalledTimes(1);
    expect(migrated.unsubscribe).not.toHaveBeenCalled();
    expect(heartbeat).toHaveBeenCalledWith('cc100-01', Buffer.from('new connection'));
  });

  it('lists a connected mismatched runtime in a dedicated update status and publishes a connection-bound policy', async () => {
    const claimed = {
      ...controller(),
      trustState: 'claimed' as const,
      lastHeartbeatAt: new Date().toISOString(),
    };
    const { service, context, tables } = await createService([claimed]);
    service.registerRuntimeStatusHandler(() => undefined);
    expect((await service.list())[0].connectivity).toBe('runtime_check');
    await tables.configurationRevisions.insert({
      controllerId: 1,
      revision: 1,
      snapshot: JSON.stringify({ logicalChannels: [{ id: 'load', capabilities: ['output'] }] }),
      contentHash: 'hash',
      state: 'applied',
      publishedAt: '2026-01-01T00:00:00.000Z',
    });
    await expect(
      service.executeCommand({
        controllerId: 1,
        channelId: 'load',
        action: 'set',
        value: true,
        expectedConfigurationRevision: 1,
      }),
    ).rejects.toThrow('runtime is being checked or replaced');
    expect(context.mqtt.publish).not.toHaveBeenCalled();
    const desired = `sha256:${'a'.repeat(64)}`;
    await service.setRuntimePolicy(1, desired, `sha256:${'b'.repeat(64)}`, 'connection-token');
    expect((await service.list())[0].connectivity).toBe('runtime_update');
    expect(context.mqtt.publish).toHaveBeenCalledWith(
      2,
      expect.stringContaining('configuration/desired'),
      JSON.stringify({ runtimeImageId: desired, runtimePolicyToken: 'connection-token' }),
      { qos: 1, retain: false },
    );
    await service.setRuntimePolicy(1, desired, desired, 'connection-token');
    expect((await service.list())[0].connectivity).toBe('online');
  });

  it('holds commands during a runtime switch-over even while the running image matches its policy', async () => {
    const claimed = { ...controller(), trustState: 'claimed' as const, lastHeartbeatAt: new Date().toISOString() };
    const { service, context, tables } = await createService([claimed]);
    service.registerRuntimeStatusHandler(() => undefined);
    await tables.configurationRevisions.insert({
      controllerId: 1,
      revision: 1,
      snapshot: JSON.stringify({ logicalChannels: [{ id: 'load', capabilities: ['output'] }] }),
      contentHash: 'hash',
      state: 'applied',
      publishedAt: '2026-01-01T00:00:00.000Z',
    });
    const image = `sha256:${'a'.repeat(64)}`;
    await service.setRuntimePolicy(1, image, image, 'connection-token');
    jest.mocked(context.mqtt.publish).mockClear();
    const command = { channelId: 'load', action: 'set', value: true, expectedConfigurationRevision: 1 };
    const principal = { userId: 7, authenticationMethod: 'session' as const };

    service.setRuntimeSwitchOver(1, true);
    expect(service.runtimeGate(1)).toBe('runtime_update');
    expect((await service.list())[0].connectivity).toBe('runtime_update');
    // A manual command is audited as failed; it never reaches the controller.
    await expect(service.manualCommand(1, command, principal)).resolves.toMatchObject({
      result: 'transport_failure',
    });
    await expect(service.executeCommand({ ...command, controllerId: 1 })).rejects.toThrow(
      'runtime is being checked or replaced',
    );
    expect(context.mqtt.publish).not.toHaveBeenCalled();

    service.setRuntimeSwitchOver(1, false);
    expect(service.runtimeGate(1)).toBeNull();
    expect((await service.list())[0].connectivity).toBe('online');
    // The command goes out again; nobody answers it here.
    await expect(
      service.executeCommand({ ...command, controllerId: 1, acknowledgementTimeoutSeconds: 1 }),
    ).rejects.toMatchObject({ kind: 'acknowledgement-timeout' });
    expect(context.mqtt.publish).toHaveBeenCalledWith(
      2,
      expect.stringContaining('commands'),
      expect.any(String),
      expect.anything(),
    );
  });

  // A policy naming an empty image would make that runtime drop the whole message, configuration included.
  it('sends no runtime policy to a runtime that reports no image ID', async () => {
    const { service, context, tables } = await createService([{ ...controller(), trustState: 'claimed' }]);
    service.registerRuntimeStatusHandler(() => undefined);
    await tables.configurationRevisions.insert({
      controllerId: 1,
      revision: 1,
      snapshot: '{}',
      contentHash: 'hash',
      state: 'published',
      publishedAt: '2026-01-01T00:00:00.000Z',
    });
    const publish = jest.mocked(context.mqtt.publish);
    await service.setRuntimePolicy(1, '', '', 'boot-token');
    expect(publish).toHaveBeenCalledTimes(1);
    expect(JSON.parse(publish.mock.calls[0][2] as string)).toEqual({
      protocolVersion: expect.anything(),
      revision: 1,
      contentHash: 'hash',
      snapshot: {},
    });
    expect(service.isRuntimeUpdateRequired(1)).toBe(false);
  });

  it.each([1, 2])(
    'retries runtime policy after publication %s fails without unblocking commands',
    async (failedPublication) => {
      const { service, context, tables } = await createService([{ ...controller(), trustState: 'claimed' }]);
      service.registerRuntimeStatusHandler(() => undefined);
      await tables.configurationRevisions.insert({
        controllerId: 1,
        revision: 1,
        snapshot: '{}',
        contentHash: 'hash',
        state: 'published',
        publishedAt: '2026-01-01T00:00:00.000Z',
      });
      const publish = jest.mocked(context.mqtt.publish);
      if (failedPublication === 2) publish.mockResolvedValueOnce(undefined);
      publish.mockRejectedValueOnce(new Error('broker unavailable'));
      const image = `sha256:${'a'.repeat(64)}`;
      await expect(service.setRuntimePolicy(1, image, image, 'boot-token')).rejects.toThrow('broker unavailable');
      expect(service.isRuntimeUpdateRequired(1)).toBe(true);
      publish.mockClear();
      await service.setRuntimePolicy(1, image, image, 'boot-token');
      expect(publish).toHaveBeenCalledTimes(2);
      expect(service.isRuntimeUpdateRequired(1)).toBe(false);
    },
  );

  it.each([
    { runtime: 'a runtime without the fast heartbeat', capabilities: '["heartbeat"]', fresh: 89_000, stale: 91_000 },
    {
      runtime: 'a fast-heartbeat runtime',
      capabilities: '["heartbeat","heartbeat-10s-v1"]',
      fresh: 24_000,
      stale: 26_000,
    },
  ])('marks $runtime stale after its own silence limit', async ({ capabilities, fresh, stale }) => {
    const { service } = await createService([{ ...controller(), trustState: 'claimed' as const, capabilities }]);
    const heartbeatAt = jest.spyOn(service.diagnostics, 'heartbeatAt');
    heartbeatAt.mockReturnValue(new Date(Date.now() - fresh).toISOString());
    expect((await service.list())[0].connectivity).toBe('online');
    heartbeatAt.mockReturnValue(new Date(Date.now() - stale).toISOString());
    expect((await service.list())[0].connectivity).toBe('stale');
  });

  it('marks a controller stale as soon as its last will arrives, until a newer connection is heard', async () => {
    const { service } = await createService([{ ...controller(), trustState: 'claimed' as const }]);
    const streamId = '11111111-1111-4111-8111-111111111111';
    let sequence = 0;
    const heartbeat = (connection: number) =>
      service.diagnostics.ingest(
        1,
        'heartbeat',
        Buffer.from(
          JSON.stringify({ timestamp: new Date().toISOString(), streamId, sequence: ++sequence, connection }),
        ),
      );
    const will = (connection: number, id = streamId) =>
      service.diagnostics.ingest(1, 'last-will', Buffer.from(JSON.stringify({ streamId: id, connection })));
    const connectivity = async () => (await service.list())[0].connectivity;

    expect(heartbeat(1)).toBe(true);
    expect(await connectivity()).toBe('online');
    expect(will(1, '22222222-2222-4222-8222-222222222222')).toBe(false);
    expect(await connectivity()).toBe('online');
    expect(will(1)).toBe(true);
    expect(await connectivity()).toBe('stale');
    heartbeat(2);
    expect(await connectivity()).toBe('online');
    // The broker may deliver the old connection's will after the runtime has already reconnected.
    expect(will(1)).toBe(false);
    expect(await connectivity()).toBe('online');
  });

  it('lists heartbeat times and connectivity without deep-copying each controller diagnostics', async () => {
    const { service } = await createService([
      { ...controller(), trustState: 'claimed' as const, lastHeartbeatAt: null },
    ]);
    const read = jest.spyOn(service.diagnostics, 'read');
    jest.spyOn(service.diagnostics, 'heartbeatAt').mockReturnValue(new Date().toISOString());
    const [listed] = await service.list();
    expect(listed.connectivity).toBe('online');
    expect(listed.lastHeartbeatAt).toEqual(expect.any(String));
    expect(read).not.toHaveBeenCalled();
  });

  it('does not expose physical-verification secrets in controller listings', async () => {
    const { service } = await createService();

    const [listed] = await service.list();

    expect(listed).not.toHaveProperty('fingerprint');
    expect(listed).not.toHaveProperty('pairingCodeHash');
  });

  it('opens the record port only after the host module initializes', async () => {
    const { service, context, open } = await createService([], [], 2);
    open.mockClear();
    (context.mqtt.subscribe as jest.Mock).mockResolvedValue({ unsubscribe: jest.fn() });

    expect(open).not.toHaveBeenCalled();
    await service.onApplicationBootstrap();
    expect(open).toHaveBeenCalledTimes(1);
    service.onModuleDestroy();
  });

  it('opens nothing while the service is constructed', () => {
    const open = jest.fn();
    new WagoService({ storage: { open } } as unknown as PluginContext);

    expect(open).not.toHaveBeenCalled();
  });

  it('retries MQTT subscriptions instead of failing module startup', async () => {
    const { service, context } = await createService([], [], 2);
    (context.mqtt.subscribe as jest.Mock).mockRejectedValueOnce(new Error('broker unavailable'));

    await expect(service.onApplicationBootstrap()).resolves.toBeUndefined();

    expect(context.logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('Could not establish WAGO MQTT subscriptions during startup'),
    );
    service.onModuleDestroy();
  });

  it('creates default settings when none have been persisted', async () => {
    const { service, tables, test } = await createService();
    await tables.settings.delete({ id: 1 });

    await expect(service.getSettings()).resolves.toEqual({
      id: 1,
      defaultMqttServerId: null,
      operationalPrefix: 'attraccess/wago',
    });
    expect(test.rows('settings')).toEqual([{ id: 1, defaultMqttServerId: null, operationalPrefix: 'attraccess/wago' }]);
  });

  it('does not overwrite a default MQTT server configured while settings are initialized', async () => {
    const { service, tables, test } = await createService();
    await tables.settings.delete({ id: 1 });
    const insert = tables.settings.insert.bind(tables.settings);
    jest.spyOn(tables.settings, 'insert').mockImplementationOnce(async () => {
      // Another caller creates the single settings row, with a default broker, just before this insert.
      await insert({ id: 1, defaultMqttServerId: 2, operationalPrefix: 'attraccess/wago' });
      throw new PluginStorageUniqueViolation();
    });

    await expect(service.getSettings()).resolves.toEqual({
      id: 1,
      defaultMqttServerId: 2,
      operationalPrefix: 'attraccess/wago',
    });
    expect(test.rows('settings')).toHaveLength(1);
  });

  it('keeps the host running when initial WAGO MQTT subscriptions fail', async () => {
    const { service, context } = await createService([], [], 2);
    (context.mqtt.subscribe as jest.Mock).mockRejectedValue(new Error('broker unavailable'));

    await expect(service.onApplicationBootstrap()).resolves.toBeUndefined();

    expect(context.logger.warn).toHaveBeenCalledWith(
      'Could not establish WAGO MQTT subscriptions during startup: Error: broker unavailable',
    );
    service.onModuleDestroy();
  });

  it('fails startup when WAGO subscription configuration cannot be read', async () => {
    const { service, context, tables } = await createService([], [], 2);
    jest.spyOn(tables.settings, 'get').mockRejectedValue(new Error('settings unavailable'));

    await expect(service.onApplicationBootstrap()).rejects.toThrow('settings unavailable');

    expect(context.logger.warn).not.toHaveBeenCalled();
    service.onModuleDestroy();
  });

  it('preserves the MQTT server during a prefix-only settings update', async () => {
    const { service, test } = await createService([], [], 2);

    await service.setSettings(undefined, 'customer/wago');

    expect(test.rows('settings')[0]).toMatchObject({ defaultMqttServerId: 2, operationalPrefix: 'customer/wago' });
  });

  it('saves settings while a broker is offline and subscribes again later', async () => {
    const { service, context, test } = await createService([], [], 2);
    Object.assign(context, { getMqttServerConfig: jest.fn(async () => ({ id: 3 })) });
    await service.onApplicationBootstrap();
    (context.mqtt.subscribe as jest.Mock).mockRejectedValue(new Error('broker unavailable'));
    jest.useFakeTimers();
    try {
      await expect(service.setSettings(3)).resolves.toMatchObject({ defaultMqttServerId: 3 });
      expect(test.rows('settings')[0]).toMatchObject({ defaultMqttServerId: 3 });
      expect(context.logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('Could not refresh WAGO MQTT subscriptions after a settings change'),
      );

      const subscribe = (context.mqtt.subscribe as jest.Mock).mockClear();
      await jest.runOnlyPendingTimersAsync();
      expect(subscribe).toHaveBeenCalledWith(3, expect.any(String), expect.any(Function));
    } finally {
      service.onModuleDestroy();
      jest.useRealTimers();
    }
  });

  it('still refuses invalid settings without storing them', async () => {
    const { service, context, test } = await createService([{ ...controller(), trustState: 'claimed' }], [], 2);
    const getMqttServerConfig = jest.fn<Promise<{ id: number } | null>, []>(async () => ({ id: 2 }));
    Object.assign(context, { getMqttServerConfig });
    await expect(service.setSettings(2, 'customer/wago')).rejects.toThrow('prefix cannot change');
    getMqttServerConfig.mockResolvedValue(null);
    await expect(service.setSettings(99)).rejects.toThrow('MQTT server 99 not found');
    expect(test.rows('settings')[0]).toMatchObject({ defaultMqttServerId: 2, operationalPrefix: 'attraccess/wago' });
  });

  it('requires a non-empty matching fingerprint', async () => {
    const { service } = await createService();
    const matchesVerifier = Reflect.get(service, 'matchesVerifier') as (item: WagoController, value: string) => boolean;

    expect(matchesVerifier(controller(), '')).toBe(false);
  });

  it('accepts a heartbeat that omits the optional sequence', async () => {
    const claimed = { ...controller(), trustState: 'claimed' as const };
    const { service, test } = await createService([claimed]);
    const onHeartbeat = (
      Reflect.get(service, 'onHeartbeat') as (hardwareId: string, payload: Buffer) => Promise<void>
    ).bind(service);

    await onHeartbeat(
      claimed.hardwareId,
      Buffer.from(
        JSON.stringify({
          hardwareId: claimed.hardwareId,
          pairingCode: '482931',
          protocolVersion: '1.0.0',
          runtimeVersion: '1.0.0',
          capabilities: ['claim', 'heartbeat', 'configuration-v1'],
        }),
      ),
    );

    expect(test.rows('controllers')[0]).toMatchObject({ lastSequence: '4', lastHeartbeatAt: expect.any(String) });
  });

  it('does not overwrite newly committed broker or credential bindings with an in-flight old heartbeat', async () => {
    const claimed = { ...controller(), trustState: 'claimed' as const, credentialEpoch: 'old-epoch' };
    const { service, tables, test } = await createService([claimed]);
    const update = tables.controllers.update.bind(tables.controllers);
    jest.spyOn(tables.controllers, 'update').mockImplementationOnce(async (where, patch, options) => {
      // The SSH transaction commits after the heartbeat read and before its write.
      await update({ id: claimed.id }, { mqttServerId: 3, credentialEpoch: 'new-epoch' });
      return update(where, patch, options);
    });
    const onHeartbeat = (Reflect.get(service, 'onHeartbeat') as (id: string, payload: Buffer) => Promise<void>).bind(
      service,
    );
    await onHeartbeat(
      claimed.hardwareId,
      Buffer.from(
        JSON.stringify({
          hardwareId: claimed.hardwareId,
          protocolVersion: '1.0.0',
          runtimeVersion: '1.0.0',
          capabilities: ['claim', 'heartbeat', 'configuration-v1'],
        }),
      ),
    );
    expect(test.rows('controllers')[0]).toMatchObject({
      mqttServerId: 3,
      credentialEpoch: 'new-epoch',
      lastHeartbeatAt: expect.any(String),
    });
  });

  it('records a heartbeat whose versions are longer than 255 characters, so the controller stays online', async () => {
    const stale = new Date(Date.now() - 5 * 60_000).toISOString();
    const claimed = { ...controller(), trustState: 'claimed' as const, lastHeartbeatAt: stale, lastSeenAt: stale };
    const { service, test } = await createService([claimed]);
    const onHeartbeat = (Reflect.get(service, 'onHeartbeat') as (id: string, payload: Buffer) => Promise<void>).bind(
      service,
    );
    // The controller reports its versions without a length limit; the columns are unbounded text.
    const runtimeVersion = `1.0.0+${'r'.repeat(300)}`;
    const protocolVersion = `1.0.0+${'p'.repeat(300)}`;
    await onHeartbeat(
      claimed.hardwareId,
      Buffer.from(
        JSON.stringify({
          hardwareId: claimed.hardwareId,
          protocolVersion,
          runtimeVersion,
          capabilities: ['heartbeat'],
        }),
      ),
    );
    const [row] = test.rows('controllers');
    expect(row).toMatchObject({ runtimeVersion, protocolVersion });
    expect(row.lastSeenAt > stale).toBe(true);
  });

  it('persists a valid canonical heartbeat when the bounded diagnostics cache is full', async () => {
    const claimed = { ...controller(), id: 257, trustState: 'claimed' as const };
    const { service, test } = await createService([claimed]);
    const updateEvidence = jest.fn();
    service.registerRuntimeStatusHandler(updateEvidence);
    const timestamp = new Date().toISOString();
    const streamId = '00000000-0000-4000-8000-000000000001';
    for (let id = 1; id <= 256; id++) {
      service.diagnostics.ingest(id, 'heartbeat', Buffer.from(JSON.stringify({ timestamp, streamId, sequence: 1 })));
    }
    const onHeartbeat = (
      Reflect.get(service, 'onHeartbeat') as (hardwareId: string, payload: Buffer) => Promise<void>
    ).bind(service);

    await onHeartbeat(
      claimed.hardwareId,
      Buffer.from(
        JSON.stringify({
          hardwareId: claimed.hardwareId,
          pairingCode: '482931',
          protocolVersion: '1.0.0',
          runtimeVersion: '1.0.0',
          capabilities: ['claim', 'heartbeat', 'configuration-v1'],
          timestamp,
          streamId,
          sequence: 1,
          runtimeImageId: `sha256:${'a'.repeat(64)}`,
        }),
      ),
    );

    expect(service.diagnostics.read(claimed.id).heartbeatAt).toBeUndefined();
    expect(updateEvidence).toHaveBeenCalledWith(
      claimed.id,
      expect.objectContaining({ imageId: `sha256:${'a'.repeat(64)}`, streamId, sequence: 1 }),
    );
    expect(test.rows('controllers')[0]).toMatchObject({ lastHeartbeatAt: timestamp, lastSeenAt: expect.any(String) });
  });

  it('does not regress a persisted heartbeat with an older canonical heartbeat when the diagnostics cache is full', async () => {
    const timestamp = new Date(Date.now() - 60_000).toISOString();
    const claimed = {
      ...controller(),
      id: 257,
      trustState: 'claimed' as const,
      lastHeartbeatAt: new Date(Date.now()).toISOString(),
      lastSeenAt: new Date(Date.now() - 31_000).toISOString(),
    };
    const { service, test } = await createService([claimed]);
    const streamId = '00000000-0000-4000-8000-000000000001';
    for (let id = 1; id <= 256; id++) {
      service.diagnostics.ingest(id, 'heartbeat', Buffer.from(JSON.stringify({ timestamp, streamId, sequence: 1 })));
    }
    const onHeartbeat = (
      Reflect.get(service, 'onHeartbeat') as (hardwareId: string, payload: Buffer) => Promise<void>
    ).bind(service);

    await onHeartbeat(
      claimed.hardwareId,
      Buffer.from(
        JSON.stringify({
          hardwareId: claimed.hardwareId,
          pairingCode: '482931',
          protocolVersion: '1.0.0',
          runtimeVersion: '1.0.0',
          capabilities: ['claim', 'heartbeat', 'configuration-v1'],
          timestamp,
          streamId,
          sequence: 1,
        }),
      ),
    );

    expect(test.rows('controllers')[0]).toMatchObject({
      lastHeartbeatAt: claimed.lastHeartbeatAt,
      lastSeenAt: claimed.lastSeenAt,
    });
    expect(test.rows('controllers')[0].lastHeartbeatAt).not.toBe(timestamp);
  });

  it('keeps replacement subscriptions inert until they replace the active generation', async () => {
    const { service, context, subscriptions } = await createService([], [], 2);
    const subscribeConfiguredServers = (Reflect.get(service, 'subscribeConfiguredServers') as () => Promise<void>).bind(
      service,
    );

    await subscribeConfiguredServers();
    const firstCallback = (context.mqtt.subscribe as jest.Mock).mock.calls[0][2] as (message: {
      topic: string;
      payload: Buffer;
    }) => Promise<void>;
    let finishSubscription!: () => void;
    let secondCallback!: (message: { topic: string; payload: Buffer }) => Promise<void>;
    (context.mqtt.subscribe as jest.Mock).mockImplementationOnce((_serverId, _topic, callback) => {
      secondCallback = callback;
      return new Promise((resolve) => {
        finishSubscription = () => {
          const subscription = { unsubscribe: jest.fn() };
          subscriptions.push(subscription);
          resolve(subscription);
        };
      });
    });
    const rebuild = subscribeConfiguredServers();
    await new Promise<void>((resolve) => setImmediate(resolve));
    const message = { topic: 'attraccess/wago/discovery/cc100-01', payload: Buffer.from('{}') };

    const onDiscovery = jest
      .spyOn(service as unknown as { onDiscovery: WagoService['onDiscovery'] }, 'onDiscovery')
      .mockResolvedValue(undefined);
    await secondCallback(message);
    expect(onDiscovery).not.toHaveBeenCalled();

    finishSubscription();
    await rebuild;
    await firstCallback(message);
    await secondCallback(message);
    expect(onDiscovery).toHaveBeenCalledTimes(1);
    expect(subscriptions[0].unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('preserves retained state delivered before replacement subscriptions activate', async () => {
    const claimed = { ...controller(), trustState: 'claimed' as const };
    const { service, context } = await createService([claimed], [], 2);
    const subscribeConfiguredServers = (Reflect.get(service, 'subscribeConfiguredServers') as () => Promise<void>).bind(
      service,
    );
    await subscribeConfiguredServers();
    const retained = Buffer.from(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        streamId: '00000000-0000-4000-8000-000000000001',
        sequence: 1,
        connected: true,
        revision: 1,
        contentHash: 'a'.repeat(64),
        outputs: { relay: true },
      }),
    );
    (context.mqtt.subscribe as jest.Mock).mockImplementation(async (_serverId, topic, callback) => {
      if (topic.endsWith('/state')) await callback({ topic, payload: retained });
      return { unsubscribe: jest.fn() };
    });

    await subscribeConfiguredServers();

    expect(service.diagnostics.read(claimed.id).outputs.relay.value).toBe(true);
  });

  it('unsubscribes an in-flight replacement when the module is destroyed', async () => {
    let finishSubscribe!: () => void;
    const { service, context, subscriptions } = await createService([], [], 2);
    (context.mqtt.subscribe as jest.Mock).mockImplementation(
      () =>
        new Promise((resolve) => {
          finishSubscribe = () => {
            const subscription = { unsubscribe: jest.fn() };
            subscriptions.push(subscription);
            resolve(subscription);
          };
        }),
    );
    const subscribeConfiguredServers = (Reflect.get(service, 'subscribeConfiguredServers') as () => Promise<void>).bind(
      service,
    );

    const rebuild = subscribeConfiguredServers();
    await new Promise<void>((resolve) => setImmediate(resolve));
    service.onModuleDestroy();
    finishSubscribe();
    await rebuild;

    expect(subscriptions[0].unsubscribe).toHaveBeenCalledTimes(1);
  });
});
