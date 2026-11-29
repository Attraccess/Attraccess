import { controllerRow, revisionRow } from '../rows.test-utils';
import { spyOnWagoStorage } from '../storage-spy.test-utils';
import { createWagoTestStorage } from '../storage/testing';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import plugin from '../plugin';
import type { WagoConfigurationRevision } from '../configuration/revision.entity';
import { WagoFlowService } from './service';
import { STREAM_A, STREAM_B } from './model';

describe('WagoFlowService schemas and dispatch', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-09-05T12:00:00.000Z'));
  });

  afterEach(() => jest.useRealTimers());

  const controller = { id: 1, hardwareId: 'cc100-01', trustState: 'claimed', mqttServerId: null };

  const revision = {
    controllerId: 1,
    revision: 1,
    contentHash: 'hash',
    state: 'applied',
    snapshot: JSON.stringify({ logicalChannels: [{ id: 'door', capabilities: ['output'] }] }),
  } as WagoConfigurationRevision;

  async function createService() {
    const trigger = jest.fn().mockResolvedValue(undefined);
    const storage = createWagoTestStorage();
    await storage.tables.controllers.insertMany([
      controllerRow({ ...controller }),
      // Only previews of another controller read this one.
      controllerRow({ id: 2, hardwareId: 'controller-2', trustState: 'claimed' }),
    ]);
    await storage.tables.settings.insert({ id: 1, defaultMqttServerId: 2, operationalPrefix: 'attraccess/wago' });
    /** Replaces the first controller's applied revisions, as a newly applied configuration does. */
    const setApplied = async (revisions: WagoConfigurationRevision[]) => {
      await storage.tables.configurationRevisions.delete({ controllerId: 1 });
      await storage.tables.configurationRevisions.insertMany(revisions.map((item) => revisionRow({ ...item })));
    };
    await setApplied([revision]);
    const spy = spyOnWagoStorage(storage);
    const context = {
      ...spy.context,
      logger: { warn: jest.fn() },
      flows: { trigger },
      mqtt: { subscribe: jest.fn().mockResolvedValue({ unsubscribe: jest.fn() }) },
    } as unknown as PluginContext;
    return { service: new WagoFlowService(context), trigger, context, setApplied, tables: spy.spied };
  }

  it('isolates filtered preview controller lookups in a shared context', async () => {
    const { service, tables } = await createService();
    await tables.configurationRevisions.insert(
      revisionRow({ controllerId: 2, revision: 1, state: 'applied', snapshot: revision.snapshot }),
    );
    tables.controllers.find.mockClear();
    const context = new Map<string, unknown>();
    const first = await service.resolveConfigSchema(
      { controllerId: 1, channelId: 'door', category: 'state' },
      'read',
      context,
      true,
    );
    const second = await service.resolveConfigSchema(
      { controllerId: 2, channelId: 'door', category: 'state' },
      'read',
      context,
      true,
    );
    expect(first.preview).toMatchObject([
      { label: 'Device', value: 'cc100-01' },
      { label: 'Channel', value: 'door' },
      { label: 'Read', value: 'Output state' },
    ]);
    expect(second.preview).toMatchObject([
      { label: 'Device', value: 'controller-2' },
      { label: 'Channel', value: 'door' },
      { label: 'Read', value: 'Output state' },
    ]);
    expect(tables.controllers.find).toHaveBeenCalledTimes(2);
    await service.resolveConfigSchema({ controllerId: 1, channelId: 'door' }, 'read', context, true);
    expect(tables.controllers.find).toHaveBeenCalledTimes(2);
  });

  it.each([1.5, Number.NaN, Number.POSITIVE_INFINITY, '1'])(
    'previews a node whose controller id %p is not an integer as one without a controller',
    async (controllerId) => {
      const { service, tables } = await createService();
      tables.controllers.find.mockClear();
      const preview = service.resolveConfigSchema({ controllerId, channelId: 'door' }, 'read', new Map(), true);
      await expect(preview).resolves.toEqual(expect.any(Object));
      // No lookup at all, like for a missing id: the integer filter would refuse the value.
      expect(tables.controllers.find).not.toHaveBeenCalled();
      // Outside a preview the claimed controllers are listed, and none is selected.
      await expect(
        service.resolveConfigSchema({ controllerId, channelId: 'door' }, 'read', new Map()),
      ).resolves.toEqual(expect.any(Object));
      service.onModuleDestroy();
    },
  );

  it('starts with an unavailable MQTT broker and retries flow subscriptions', async () => {
    const { service, context } = await createService();
    const subscribe = context.mqtt.subscribe as jest.Mock;
    subscribe.mockRejectedValueOnce(new Error('broker unavailable'));

    await expect(service.onModuleInit()).resolves.toBeUndefined();
    expect(context.logger.warn).toHaveBeenCalledWith(expect.stringContaining('broker unavailable'));

    await jest.advanceTimersByTimeAsync(60_000);
    expect(subscribe).toHaveBeenCalledTimes(2);
    service.onModuleDestroy();
  });

  it('still fails startup when flow settings cannot be read', async () => {
    const { service, tables } = await createService();
    tables.settings.get.mockRejectedValueOnce(new Error('settings unavailable'));

    await expect(service.onModuleInit()).rejects.toThrow('settings unavailable');
  });

  it('rejects an invalid operational prefix before attempting MQTT subscriptions', async () => {
    const { service, context, tables } = await createService();
    tables.settings.get.mockResolvedValueOnce({ id: 1, defaultMqttServerId: 2, operationalPrefix: 'bad/#' });

    await expect(service.onModuleInit()).rejects.toThrow();
    expect(context.mqtt.subscribe).not.toHaveBeenCalled();
  });

  it('registers the plugin before the host storage is available', async () => {
    const { context } = await createService();
    const open = jest.spyOn(context.storage, 'open').mockImplementation(() => {
      throw new Error('Host storage is not available yet');
    });
    open.mockClear();
    expect(() => plugin.register(context)).not.toThrow();
    expect(open).not.toHaveBeenCalled();
  });

  it.each(['event', 'read', 'wait'] as const)('validates applied channels for %s nodes', async (kind) => {
    const { service } = await createService();
    const config = { controllerId: 1, channelId: 'door', category: 'state', equals: false };
    await expect(service.validateConfig(config, kind)).resolves.toEqual([]);
    await expect(service.validateConfig({ ...config, channelId: 'removed' }, kind)).resolves.toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'channelId' })]),
    );
    await expect(service.validateConfig({ ...config, category: 'measurement' }, kind)).resolves.toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'category' })]),
    );
  });

  it.each(['event', 'read', 'wait'] as const)('provides a concise %s preview for the selected output', async (kind) => {
    const { service } = await createService();
    const schema = await service.resolveConfigSchema(
      {
        controllerId: 1,
        channelId: 'door',
        category: 'state',
        equals: false,
        timeoutMs: 1500,
      },
      kind,
    );
    expect(schema.preview).toMatchObject([
      { label: 'Device', value: 'cc100-01' },
      { label: 'Channel', value: 'door' },
      ...(kind === 'event'
        ? [{ label: 'When', value: 'Output state received' }]
        : kind === 'read'
          ? [{ label: 'Read', value: 'Output state' }]
          : [
              { label: 'Wait for', value: 'Output state = OFF' },
              { label: 'Timeout', value: '1.5 s' },
            ]),
    ]);
  });

  it('identifies an external meter and keeps a zero-valued wait condition visible', async () => {
    const { service, setApplied } = await createService();
    await setApplied([
      {
        ...revision,
        snapshot: JSON.stringify({
          logicalChannels: [{ id: 'power', physicalPointId: 'meter-point', capabilities: ['measurement'] }],
          physicalPoints: [{ id: 'meter-point', hardwareProfile: 'modbus', modbus: { deviceId: 'meter' } }],
          modbus: { devices: [{ id: 'meter', name: 'WAGO 879-3000' }] },
        }),
        presetProvenance: JSON.stringify({ editor: { names: { power: 'Active power' } } }),
      },
    ]);
    const schema = await service.resolveConfigSchema(
      {
        controllerId: 1,
        channelId: 'power',
        category: 'measurement',
        equals: 0,
        timeoutMs: 30_000,
      },
      'wait',
    );
    expect(schema.preview).toMatchObject([
      { label: 'Device', value: 'cc100-01' },
      { label: 'Channel', value: 'Active power · WAGO 879-3000' },
      { label: 'Wait for', value: 'Measurement = 0 (wire value)' },
      { label: 'Timeout', value: '30 s' },
    ]);
  });

  it('uses current applied channel names in the form even when the runtime cache is populated', async () => {
    const { service, setApplied } = await createService();
    await service.refresh();
    await setApplied([
      {
        ...revision,
        snapshot: JSON.stringify({ logicalChannels: [{ id: 'new-input', capabilities: ['input'] }] }),
        presetProvenance: JSON.stringify({ editor: { names: { 'new-input': 'Door contact' } } }),
      },
    ]);
    await expect(
      service.resolveConfigSchema({ controllerId: 1, channelId: 'new-input' }, 'event'),
    ).resolves.toMatchObject({
      properties: { channelId: { oneOf: [{ const: 'new-input', title: 'Door contact' }] } },
    });
  });

  it('rejects invalid wait conditions and event filters', async () => {
    const { service } = await createService();
    const config = { controllerId: 1, channelId: 'door', category: 'state' };
    await expect(service.validateConfig({ ...config, equals: 'true', timeoutMs: 0 }, 'wait')).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'equals' }),
        expect.objectContaining({ field: 'timeoutMs' }),
      ]),
    );
    await expect(
      service.validateConfig({ ...config, minimumIntervalMs: -1, minimumChange: NaN }, 'event'),
    ).resolves.toHaveLength(2);
  });

  it('shares applied configuration lookups while validating a flow', async () => {
    const { service, tables } = await createService();
    const config = { controllerId: 1, channelId: 'door', category: 'state', equals: false };
    const context = new Map<string, unknown>();
    await Promise.all([
      service.validateConfig(config, 'event', context),
      service.validateConfig(config, 'read', context),
      service.validateConfig(config, 'wait', context),
    ]);
    expect(tables.configurationRevisions.find).toHaveBeenCalledTimes(1);
  });

  it('serializes concurrent controller messages before asynchronous channel resolution', async () => {
    const { service } = await createService();
    await service.refresh();
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const channels = jest
      .spyOn(
        service as unknown as { channels(id: number): Promise<Array<{ id: string; capabilities: string[] }>> },
        'channels',
      )
      .mockImplementationOnce(async () => {
        await held;
        return [{ id: 'door', capabilities: ['output'] }];
      });
    const topic = 'attraccess/wago/v1/controllers/cc100-01/state';
    const event = (sequence: number) =>
      Buffer.from(
        JSON.stringify({
          streamId: STREAM_A,
          sequence,
          timestamp: new Date().toISOString(),
          connected: true,
          revision: 1,
          contentHash: 'hash',
          outputs: { door: sequence === 2 },
        }),
      );
    const first = service['onMessage'](2, 'attraccess/wago', topic, event(1));
    const second = service['onMessage'](2, 'attraccess/wago', topic, event(2));
    await Promise.resolve();
    await Promise.resolve();
    expect(channels).toHaveBeenCalledTimes(1);
    release();
    await Promise.all([first, second]);
    expect(service.read({ controllerId: 1, channelId: 'door' })).toMatchObject({ sequence: 2, value: true });
  });

  it('caches a validated retained state and dispatches matching trigger nodes', async () => {
    const { service, trigger, tables } = await createService();
    await service.refresh();
    await service['onMessage'](
      2,
      'attraccess/wago',
      'attraccess/wago/v1/controllers/cc100-01/state',
      Buffer.from(
        JSON.stringify({
          streamId: STREAM_A,
          sequence: 1,
          timestamp: '2026-08-30T00:00:00.000Z',
          connected: true,
          revision: 1,
          contentHash: 'hash',
          outputs: { door: true },
        }),
      ),
    );
    expect(service.read({ controllerId: 1, channelId: 'door' })).toMatchObject({ value: true, sequence: 1 });
    expect(trigger).toHaveBeenCalledWith(
      'plugin.wago.event-received',
      expect.any(Function),
      expect.objectContaining({ wago: expect.objectContaining({ channelId: 'door', value: true }) }),
    );
    expect(tables.controllers.get).not.toHaveBeenCalled();
  });

  it('ignores duplicate sequences and resolves waiters from later state', async () => {
    const { service, trigger } = await createService();
    await service.refresh();
    const topic = 'attraccess/wago/v1/controllers/cc100-01/state';
    const event = (sequence: number, value: boolean) =>
      Buffer.from(
        JSON.stringify({
          streamId: STREAM_A,
          sequence,
          timestamp: new Date().toISOString(),
          connected: true,
          revision: 1,
          contentHash: 'hash',
          outputs: { door: value },
        }),
      );
    await service['onMessage'](2, 'attraccess/wago', topic, event(1, false));
    const waiting = service.wait({
      controllerId: 1,
      channelId: 'door',
      category: 'state',
      equals: true,
      timeoutMs: 100,
    });
    await service['onMessage'](2, 'attraccess/wago', topic, event(1, true));
    await service['onMessage'](2, 'attraccess/wago', topic, event(2, true));
    await expect(waiting).resolves.toMatchObject({ value: true, sequence: 2 });
    expect(trigger).toHaveBeenCalledTimes(2);
  });

  it('only evaluates waiters for the updated channel state', async () => {
    const { service } = await createService();
    await service.refresh();
    const topic = 'attraccess/wago/v1/controllers/cc100-01/state';
    const event = (outputs: Record<string, boolean>) =>
      Buffer.from(
        JSON.stringify({
          streamId: STREAM_A,
          sequence: 1,
          timestamp: '2026-08-30T00:00:00.000Z',
          connected: true,
          revision: 1,
          contentHash: 'hash',
          outputs,
        }),
      );
    const waiting = service.wait({
      controllerId: 1,
      channelId: 'door',
      category: 'state',
      equals: true,
      timeoutMs: 100,
    });
    const read = jest.spyOn(service, 'read');

    await service['onMessage'](2, 'attraccess/wago', topic, event({ door: false }));

    expect(read).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(100);
    await expect(waiting).resolves.toBeNull();
  });

  describe('presence of a fast-heartbeat runtime', () => {
    const root = 'attraccess/wago/v1/controllers/cc100-01';
    let sequence = 0;
    async function createFast(capabilities = '["heartbeat-10s-v1","last-will-v1"]') {
      const created = await createService();
      await created.tables.controllers.update({ id: 1 }, { capabilities });
      await created.service.refresh();
      const state = (value: boolean, connection = 1) =>
        created.service['onMessage'](
          2,
          'attraccess/wago',
          `${root}/state`,
          Buffer.from(
            JSON.stringify({
              streamId: STREAM_A,
              sequence: ++sequence,
              connection,
              timestamp: new Date().toISOString(),
              connected: true,
              revision: 1,
              contentHash: 'hash',
              outputs: { door: value },
            }),
          ),
        );
      const lastWill = (connection: number, streamId: string = STREAM_A) =>
        created.service['onMessage'](
          2,
          'attraccess/wago',
          `${root}/last-will`,
          Buffer.from(JSON.stringify({ streamId, connection })),
        );
      const wait = () =>
        created.service.wait({ controllerId: 1, channelId: 'door', category: 'state', equals: true, timeoutMs: 100 });
      return { ...created, state, lastWill, wait };
    }

    it.each([
      { capabilities: '["heartbeat-10s-v1"]', silence: 24_000, matches: true },
      { capabilities: '["heartbeat-10s-v1"]', silence: 26_000, matches: false },
      { capabilities: '[]', silence: 26_000, matches: true },
      { capabilities: '[]', silence: 91_000, matches: false },
    ])('wait-for-state after $silence ms with $capabilities', async ({ capabilities, silence, matches }) => {
      const { state, wait } = await createFast(capabilities);
      await state(true);
      await jest.advanceTimersByTimeAsync(silence);
      const waiting = wait();
      await jest.advanceTimersByTimeAsync(100);
      expect(Boolean(await waiting)).toBe(matches);
    });

    it('stops matching cached values on the last will and matches again after a reconnect', async () => {
      const { state, lastWill, wait } = await createFast();
      await state(true);
      await lastWill(1, STREAM_B);
      await expect(wait()).resolves.not.toBeNull();
      await lastWill(1);
      const waiting = wait();
      await jest.advanceTimersByTimeAsync(100);
      await expect(waiting).resolves.toBeNull();
      await state(true, 2);
      await lastWill(1);
      await expect(wait()).resolves.not.toBeNull();
    });

    it('dispatches an unchanged state repeated by heartbeats only about every 30 s, and changes at once', async () => {
      const { state, trigger } = await createFast();
      for (let repeat = 0; repeat < 4; repeat++) {
        await state(true);
        await jest.advanceTimersByTimeAsync(10_000);
      }
      expect(trigger).toHaveBeenCalledTimes(2);
      await state(false);
      expect(trigger).toHaveBeenCalledTimes(3);
    });

    const fault = (service: WagoFlowService, code: string) =>
      service['onMessage'](
        2,
        'attraccess/wago',
        `${root}/faults`,
        Buffer.from(
          JSON.stringify({
            streamId: STREAM_A,
            sequence: ++sequence,
            timestamp: new Date().toISOString(),
            channelId: 'door',
            code,
            message: 'The output could not be read.',
          }),
        ),
      );

    it.each([
      { capabilities: '["heartbeat-10s-v1"]', dispatched: 2 },
      { capabilities: '[]', dispatched: 4 },
    ])(
      'dispatches an unchanged fault repeated every 10 s $dispatched times in 40 s with $capabilities',
      async ({ capabilities, dispatched }) => {
        const { service, state, trigger } = await createFast(capabilities);
        await state(true);
        trigger.mockClear();
        for (let repeat = 0; repeat < 4; repeat++) {
          await fault(service, 'read_failed');
          await jest.advanceTimersByTimeAsync(10_000);
        }
        expect(trigger).toHaveBeenCalledTimes(dispatched);
        // Another fault is news at once.
        await fault(service, 'write_failed');
        expect(trigger).toHaveBeenCalledTimes(dispatched + 1);
      },
    );

    it('forgets the dispatched repeats together with the cached values they belong to', async () => {
      const { service, state, setApplied } = await createFast();
      await state(true);
      await fault(service, 'read_failed');
      expect(service['dispatchedStates'].size).toBe(2);
      await setApplied([]);
      await service.refresh();
      expect(service['cache'].size).toBe(0);
      expect(service['dispatchedStates'].size).toBe(0);
    });

    it('keeps a measurement sample of a fast runtime for 90 s, as long as heartbeats keep the controller current', async () => {
      const { service, state, setApplied } = await createFast();
      await setApplied([
        {
          ...revision,
          snapshot: JSON.stringify({
            logicalChannels: [
              { id: 'door', capabilities: ['output'] },
              { id: 'power', capabilities: ['measurement'] },
            ],
          }),
        } as WagoConfigurationRevision,
      ]);
      await service.refresh();
      await state(true);
      await service['onMessage'](
        2,
        'attraccess/wago',
        `${root}/measurements`,
        Buffer.from(
          JSON.stringify({
            streamId: STREAM_A,
            sequence: ++sequence,
            timestamp: new Date().toISOString(),
            channelId: 'power',
            value: 1000,
            unit: 'milliwatt',
            kind: 'live',
          }),
        ),
      );
      const heartbeats = async (duration: number) => {
        for (let elapsed = 0; elapsed < duration; elapsed += 10_000) {
          await jest.advanceTimersByTimeAsync(10_000);
          await state(true);
        }
      };
      const resolves = async () => {
        const waiting = service.wait({ controllerId: 1, channelId: 'power', category: 'measurement', timeoutMs: 100 });
        await jest.advanceTimersByTimeAsync(100);
        return Boolean(await waiting);
      };
      await heartbeats(30_000);
      // Older than the 25 s stale rule of the controller, but a measurement is only re-sent every 30 s.
      await expect(resolves()).resolves.toBe(true);
      await heartbeats(60_000);
      await jest.advanceTimersByTimeAsync(1_000);
      await expect(resolves()).resolves.toBe(false);
    });
  });

  it('cancels pending state waits during shutdown', async () => {
    const { service } = await createService();
    const waiting = service.wait({
      controllerId: 1,
      channelId: 'door',
      category: 'state',
      equals: true,
      timeoutMs: 2_147_483_647,
    });
    service.onModuleDestroy();
    await expect(waiting).resolves.toBeNull();
    expect(service['waiters'].size).toBe(0);
  });

  it('loads only the latest applied revision per controller and prunes removed channel state', async () => {
    const { service, setApplied, tables } = await createService();
    await service.refresh();
    await service['onMessage'](
      2,
      'attraccess/wago',
      'attraccess/wago/v1/controllers/cc100-01/state',
      Buffer.from(
        JSON.stringify({
          streamId: STREAM_A,
          sequence: 1,
          timestamp: '2026-08-30T00:00:00.000Z',
          connected: true,
          revision: 1,
          contentHash: 'hash',
          outputs: { door: true },
        }),
      ),
    );
    tables.configurationRevisions.aggregate.mockClear();
    tables.configurationRevisions.find.mockClear();
    await setApplied([]);

    await service.refresh();

    // The newest revision number is one aggregate per controller (no snapshots move); with no applied revision left
    // there is nothing to read, and the per-controller channel lookup is never used.
    expect(tables.configurationRevisions.aggregate).toHaveBeenCalledTimes(2);
    for (const controllerId of [1, 2])
      expect(tables.configurationRevisions.aggregate).toHaveBeenCalledWith('revision', {
        controllerId,
        state: 'applied',
      });
    expect(tables.configurationRevisions.find).not.toHaveBeenCalled();
    expect(service.read({ controllerId: 1, channelId: 'door' })).toBeNull();
  });

  it('isolates messages from another MQTT server and accepts a newer controller restart', async () => {
    const { service } = await createService();
    await service.refresh();
    const topic = 'attraccess/wago/v1/controllers/cc100-01/state';
    const event = (sequence: number, timestamp: string, value: boolean, streamId = STREAM_A) =>
      Buffer.from(
        JSON.stringify({
          streamId,
          sequence,
          timestamp,
          connected: true,
          revision: 1,
          contentHash: 'hash',
          outputs: { door: value },
        }),
      );
    await service['onMessage'](3, 'attraccess/wago', topic, event(1, '2026-08-30T00:00:00.000Z', true));
    expect(service.read({ controllerId: 1, channelId: 'door', category: 'state' })).toBeNull();
    await service['onMessage'](2, 'attraccess/wago', topic, event(10, '2026-08-30T00:00:00.000Z', false));
    await service['onMessage'](2, 'attraccess/wago', topic, event(1, new Date().toISOString(), true, STREAM_B));
    expect(service.read({ controllerId: 1, channelId: 'door', category: 'state' })).toMatchObject({
      sequence: 1,
      value: true,
    });
  });

  it('uses source timestamps for stale state and returns node-specific schemas', async () => {
    const { service } = await createService();
    await service.refresh();
    const topic = 'attraccess/wago/v1/controllers/cc100-01/state';
    await service['onMessage'](
      2,
      'attraccess/wago',
      topic,
      Buffer.from(
        JSON.stringify({
          streamId: STREAM_A,
          sequence: 1,
          timestamp: new Date(Date.now() - 90_001).toISOString(),
          connected: true,
          revision: 1,
          contentHash: 'hash',
          outputs: { door: true },
        }),
      ),
    );
    const state = service.read({ controllerId: 1, channelId: 'door', category: 'state' });
    expect(state && service.payload(state)).toMatchObject({ stale: true });
    const eventSchema = await service.resolveConfigSchema({ controllerId: 1, channelId: 'door' }, 'event');
    const waitSchema = await service.resolveConfigSchema(
      { controllerId: 1, channelId: 'door', category: 'state' },
      'wait',
    );
    expect(eventSchema).toMatchObject({
      required: ['controllerId', 'channelId', 'category'],
      properties: { minimumIntervalMs: expect.any(Object) },
    });
    expect(waitSchema).toMatchObject({ properties: { equals: { type: 'boolean' }, timeoutMs: expect.any(Object) } });
    expect((waitSchema.properties as Record<string, { maximum: number }>).timeoutMs.maximum).toBe(2_147_483_647);
  });

  it.each(['event', 'read', 'wait'] as const)('offers state for input-only channels in the %s editor', async (kind) => {
    const { service } = await createService();
    const originalSnapshot = revision.snapshot;
    revision.snapshot = JSON.stringify({ logicalChannels: [{ id: 'door', capabilities: ['input'] }] });
    try {
      await service.refresh();

      const schema = await service.resolveConfigSchema({ controllerId: 1, channelId: 'door', category: 'state' }, kind);

      expect((schema.properties as Record<string, { oneOf: Array<{ const: string }> }>).category.oneOf).toEqual([
        { const: 'state', title: 'state' },
        ...(kind === 'event' ? [{ const: 'fault', title: 'fault' }] : []),
      ]);
      if (kind === 'wait') expect(schema).toMatchObject({ properties: { equals: { type: 'boolean' } } });
    } finally {
      revision.snapshot = originalSnapshot;
    }
  });

  describe('disabled channels', () => {
    const disabledRevision = {
      ...revision,
      snapshot: JSON.stringify({
        logicalChannels: [
          { id: 'door', capabilities: ['output'] },
          { id: 'power', capabilities: ['measurement'], enabled: false },
          { id: 'energy', capabilities: ['measurement'] },
        ],
      }),
    } as WagoConfigurationRevision;
    const measurementTopic = 'attraccess/wago/v1/controllers/cc100-01/measurements';
    async function prepared() {
      const setup = await createService();
      await setup.setApplied([disabledRevision]);
      await setup.service.refresh();
      const message = (topic: string, body: Record<string, unknown>) =>
        setup.service['onMessage'](
          2,
          'attraccess/wago',
          topic,
          Buffer.from(JSON.stringify({ streamId: STREAM_A, timestamp: new Date().toISOString(), ...body })),
        );
      await message('attraccess/wago/v1/controllers/cc100-01/state', {
        sequence: 1,
        connected: true,
        revision: 1,
        contentHash: 'hash',
        outputs: { door: true },
      });
      return { ...setup, message };
    }

    it.each(['event', 'read', 'wait'] as const)(
      'offers no categories for a disabled channel in the %s editor',
      async (kind) => {
        const { service } = await prepared();
        const schema = await service.resolveConfigSchema({ controllerId: 1, channelId: 'power' }, kind);
        const properties = schema.properties as Record<string, { oneOf: Array<{ const: string; title: string }> }>;
        expect(properties.category.oneOf).toEqual([]);
        expect(properties.channelId.oneOf).toContainEqual({ const: 'power', title: 'power (disabled)' });
        await expect(
          service.validateConfig({ controllerId: 1, channelId: 'power', category: 'measurement' }, kind),
        ).resolves.toContainEqual(expect.objectContaining({ field: 'category' }));
      },
    );

    it('never stores, dispatches or reads a disabled channel, even if a runtime publishes it', async () => {
      const { service, trigger, message } = await prepared();
      trigger.mockClear();
      await message(measurementTopic, {
        sequence: 1,
        channelId: 'power',
        value: 1000,
        unit: 'milliwatt',
        kind: 'live',
      });
      expect(trigger).not.toHaveBeenCalled();
      const config = { controllerId: 1, channelId: 'power', category: 'measurement' };
      expect(service.read(config)).toBeNull();
      await expect(service.wait({ ...config, timeoutMs: 60_000 })).resolves.toBeNull();
      await message(measurementTopic, { sequence: 2, channelId: 'energy', value: 7, unit: 'milliwatt', kind: 'live' });
      expect(service.read({ controllerId: 1, channelId: 'energy', category: 'measurement' })).toMatchObject({
        value: 7,
      });
    });

    it('drops samples cached before a channel was disabled', async () => {
      const { service, setApplied } = await createService();
      const message = (topic: string, body: Record<string, unknown>) =>
        service['onMessage'](
          2,
          'attraccess/wago',
          topic,
          Buffer.from(JSON.stringify({ streamId: STREAM_A, timestamp: new Date().toISOString(), ...body })),
        );
      const enabledRevision = {
        ...disabledRevision,
        snapshot: disabledRevision.snapshot.replace(',"enabled":false', ''),
      } as WagoConfigurationRevision;
      await setApplied([enabledRevision]);
      await service.refresh();
      await message('attraccess/wago/v1/controllers/cc100-01/state', {
        sequence: 1,
        connected: true,
        revision: 1,
        contentHash: 'hash',
        outputs: {},
      });
      await message(measurementTopic, {
        sequence: 1,
        channelId: 'power',
        value: 1000,
        unit: 'milliwatt',
        kind: 'live',
      });
      const config = { controllerId: 1, channelId: 'power', category: 'measurement' };
      expect(service.read(config)).toMatchObject({ value: 1000 });
      await setApplied([{ ...disabledRevision, revision: 2 }]);
      await service.refresh();
      expect(service.read(config)).toBeNull();
      expect(service['cache'].size).toBe(0);
    });

    it('reads a channel again once a later revision enables it, from a per-controller set of disabled IDs', async () => {
      const { service, setApplied, message } = await prepared();
      const config = { controllerId: 1, channelId: 'power', category: 'measurement' };
      expect(service['disabledChannelCache'].get(1)).toEqual(new Set(['power']));
      const enabledRevision = {
        ...disabledRevision,
        revision: 2,
        snapshot: disabledRevision.snapshot.replace(',"enabled":false', ''),
      } as WagoConfigurationRevision;
      await setApplied([enabledRevision]);
      await service.refresh();
      expect(service['disabledChannelCache'].get(1)).toEqual(new Set());
      await message('attraccess/wago/v1/controllers/cc100-01/state', {
        sequence: 2,
        connected: true,
        revision: 2,
        contentHash: 'hash',
        outputs: {},
      });
      await message(measurementTopic, { sequence: 1, channelId: 'power', value: 5, unit: 'milliwatt', kind: 'live' });
      expect(service.read(config)).toMatchObject({ value: 5 });
    });
  });

  it('keeps an on-change measurement available across 30 s keepalive gaps', async () => {
    const { service, setApplied } = await createService();
    const meterRevision = {
      ...revision,
      snapshot: JSON.stringify({ logicalChannels: [{ id: 'energy', capabilities: ['measurement'] }] }),
    } as WagoConfigurationRevision;
    await setApplied([meterRevision]);
    await service.refresh();
    const sequences: Record<string, number> = {};
    const send = (category: string, body: Record<string, unknown>) =>
      service['onMessage'](
        2,
        'attraccess/wago',
        `attraccess/wago/v1/controllers/cc100-01/${category}`,
        Buffer.from(
          JSON.stringify({
            streamId: STREAM_A,
            sequence: (sequences[category] = (sequences[category] ?? 0) + 1),
            timestamp: new Date().toISOString(),
            ...body,
          }),
        ),
      );
    const state = () => send('state', { connected: true, revision: 1, contentHash: 'hash', outputs: {} });
    const measurement = () => send('measurements', { channelId: 'energy', value: 42, unit: 'milliwatt', kind: 'live' });
    await state();
    await measurement();
    const start = Date.now();
    for (let second = 10; second <= 120; second += 10) {
      jest.setSystemTime(start + second * 1000);
      await state();
      if (second % 30 === 0) await measurement();
      const reading = service.read({ controllerId: 1, channelId: 'energy', category: 'measurement' });
      expect(reading && service.payload(reading)).toMatchObject({ available: true, value: 42 });
    }
  });

  it('resets minimum-change comparisons when units, kinds or boot streams change', async () => {
    const { service } = await createService();
    const config = { controllerId: 1, channelId: 'power', category: 'measurement', minimumChange: 10 };
    const previous = {
      controllerId: 1,
      hardwareId: 'cc100-01',
      channelId: 'power',
      category: 'measurement',
      value: 500,
      unit: 'milliampere',
      kind: 'live',
      timestamp: '2026-08-30T00:00:00.000Z',
      sequence: 1,
      streamId: STREAM_A,
      receivedAt: 0,
    } as const;

    expect(service['matchesEvent'](config, 'node', { ...previous, value: 505 }, previous)).toBe(false);
    expect(service['matchesEvent'](config, 'node', { ...previous, value: 520 }, previous)).toBe(true);
    expect(service['matchesEvent'](config, 'node', { ...previous, unit: 'ampere' }, previous)).toBe(true);
    expect(service['matchesEvent'](config, 'node', { ...previous, kind: 'cumulative' }, previous)).toBe(true);
    expect(service['matchesEvent'](config, 'node', { ...previous, streamId: STREAM_B }, previous)).toBe(true);
  });

  it('applies minimum intervals from the last dispatch for each trigger node', async () => {
    const { service } = await createService();
    const config = { controllerId: 1, channelId: 'door', category: 'state', minimumIntervalMs: 75 };
    const state = (receivedAt: number) =>
      ({
        controllerId: 1,
        hardwareId: 'cc100-01',
        channelId: 'door',
        category: 'state',
        value: true,
        timestamp: '2026-08-30T00:00:00.000Z',
        sequence: receivedAt,
        streamId: STREAM_A,
        receivedAt,
      }) as const;

    expect(service['matchesEvent'](config, 'node-1', state(0))).toBe(true);
    expect(service['matchesEvent'](config, 'node-1', state(50))).toBe(false);
    expect(service['matchesEvent'](config, 'node-1', state(100))).toBe(true);
    expect(service['matchesEvent'](config, 'node-2', state(50))).toBe(true);
  });
});
