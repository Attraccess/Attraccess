import { flowNode, hostDataWithFlows } from '../persistence.test-utils';
import { controllerRow, revisionRow } from '../rows.test-utils';
import { spyOnWagoStorage } from '../storage-spy.test-utils';
import { createWagoTestStorage } from '../storage/testing';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { configurationHash } from '../configuration/model';
import { WagoDiagnosticsStore } from './store';
import { diagnosticReferences, WagoDiagnosticsService } from './service';
import { WagoService } from '../controllers/service';

describe('diagnostic references', () => {
  const node = (id: string, resourceId: number, type = 'command', channelId = 'relay') => ({
    id,
    resourceId,
    type: `plugin.wago.${type}`,
    data: { channelId, action: 'set', expectedConfigurationRevision: 2 },
  });
  const relay = (capabilities: string[] = ['output'], settings: Record<string, unknown> = {}) => [
    { id: 'relay', capabilities, ...settings },
  ];
  it('warns only for cross-resource control and links every invalid node to its real flow', () => {
    const refs = diagnosticReferences(
      [node('a', 1), node('b', 2), node('c', 3, 'read'), node('d', 4, 'event', 'deleted')],
      relay(),
    );
    expect(refs.map((ref) => ref.conflict)).toEqual([true, true, false, false]);
    // A stored revision never invalidates a node; only its deleted channel does.
    expect(refs.map((ref) => ref.invalid)).toEqual([false, false, false, true]);
    expect(refs[3]).toMatchObject({ nodeId: 'd', href: '/resources/4/flows?node=d' });
  });
  it('does not conflict for read/event references or control on the same resource', () => {
    const refs = diagnosticReferences([node('a', 1), node('b', 1), node('c', 2, 'read')], relay());
    expect(refs.every((ref) => !ref.conflict && !ref.invalid)).toBe(true);
  });
  it('marks control references invalid when output capability was removed', () => {
    expect(diagnosticReferences([node('a', 1)], relay(['input']))[0].invalid).toBe(true);
  });
  it('marks control references on a disabled channel invalid but keeps read references valid', () => {
    const refs = diagnosticReferences([node('a', 1), node('b', 1, 'read')], relay(['output'], { enabled: false }));
    expect(refs.map((ref) => ref.invalid)).toEqual([true, false]);
  });
  it('marks a command without a supported operation invalid, as execution refuses it', () => {
    const command = { ...node('a', 1), data: { channelId: 'relay' } };
    expect(diagnosticReferences([command], relay())[0].invalid).toBe(true);
  });
  it.each([
    { action: 'set', capabilities: ['output'], invalid: false },
    { action: 'set', capabilities: ['output', 'pulse'], invalid: true },
    { action: 'pulse', capabilities: ['output', 'pulse'], invalid: false },
    { action: 'pulse', capabilities: ['output'], invalid: true },
    // Settings count too, like at execution: invalid pulse settings and legacy pulse settings without the capability.
    { action: 'pulse', capabilities: ['output', 'pulse'], pulse: { durationMs: 0 }, invalid: true },
    { action: 'set', capabilities: ['output'], pulse: { durationMs: 500 }, invalid: true },
    { action: 'release', capabilities: ['output'], invalid: true },
  ])(
    'marks a $action command on $capabilities (pulse $pulse) invalid: $invalid',
    ({ action, capabilities, pulse, invalid }) => {
      const command = { ...node('a', 1), data: { channelId: 'relay', action } };
      const settings = { pulse: pulse ?? (capabilities.includes('pulse') ? { durationMs: 500 } : undefined) };
      expect(diagnosticReferences([command], relay(capabilities, settings))[0].invalid).toBe(invalid);
    },
  );
  it('validates and detects conflicts using complete channel IDs', () => {
    const channelId = 'channel-'.repeat(20);
    const refs = diagnosticReferences(
      [node('a', 1, 'command', channelId), node('b', 2, 'command', channelId)],
      [{ id: channelId, capabilities: ['output'] }],
    );
    expect(refs.every((ref) => !ref.invalid && ref.conflict)).toBe(true);
  });
  describe('global flows', () => {
    const globalNode = (id: string, flowId: number, type = 'command', channelId = 'relay') => ({
      id,
      resourceId: null,
      flowId,
      type: `plugin.wago.${type}`,
      data: { channelId, action: 'set', expectedConfigurationRevision: 2 },
    });
    it('links global-flow nodes to the global flow editor', () => {
      const [reference] = diagnosticReferences([globalNode('a b', 3)], relay());
      expect(reference).toMatchObject({ resourceId: null, flowId: 3, href: '/devices/flows/3?node=a%20b' });
    });
    it('names the global flow of a reference', () => {
      const [named, resource] = diagnosticReferences(
        [{ ...globalNode('a', 3), flow: { name: 'Power off all' } }, node('r', 4)],
        relay(),
      );
      expect(named).toMatchObject({ flowId: 3, flowName: 'Power off all' });
      expect(resource).toMatchObject({ resourceId: 4, flowName: null });
    });
    it('conflicts a global flow with resource flows and other global flows but not with itself', () => {
      const refs = diagnosticReferences(
        [globalNode('g1', 1), globalNode('g1b', 1), globalNode('g2', 2), node('r', 4)],
        relay(),
      );
      expect(refs.map((ref) => ref.conflict)).toEqual([true, true, true, true]);
      expect(refs[0]).toMatchObject({ conflictResourceIds: [4], conflictFlowIds: [2] });
      expect(refs[3]).toMatchObject({ conflictResourceIds: [], conflictFlowIds: [1, 2] });
      const same = diagnosticReferences([globalNode('g1', 1), globalNode('g1b', 1)], relay());
      expect(same.every((ref) => !ref.conflict)).toBe(true);
    });
  });
  it('encodes node IDs as a single query parameter', () => {
    const id = 'node /?#&+%';
    const [reference] = diagnosticReferences([node(id, 1)], relay());
    const url = new URL(reference.href, 'https://example.test');
    expect(url.pathname).toBe('/resources/1/flows');
    expect(url.searchParams.get('node')).toBe(id);
    expect([...url.searchParams]).toHaveLength(1);
  });
});

/** A WagoService over in-memory storage holding one claimed controller; counts the controller table's writes. */
async function heartbeatService(controller: Record<string, unknown> = {}) {
  const storage = createWagoTestStorage();
  await storage.tables.controllers.insert(
    controllerRow({ id: 1, hardwareId: 'cc100', trustState: 'claimed', capabilities: '[]', ...controller }),
  );
  const spy = spyOnWagoStorage(storage);
  const service = new WagoService({ logger: { warn: jest.fn() }, ...spy.context } as unknown as PluginContext);
  Reflect.set(service, 'controllers', spy.spied.controllers);
  return { service, storage, writes: () => spy.writes('controllers') };
}

describe('controller diagnostics', () => {
  {
    it('keeps healthy resource controllers available when another applied snapshot is corrupt', async () => {
      const nodes = [
        flowNode({
          id: 'broken',
          resourceId: 1,
          type: 'plugin.wago.command',
          data: { controllerId: 1, channelId: 'io' },
        }),
        flowNode({
          id: 'healthy',
          resourceId: 1,
          type: 'plugin.wago.command',
          data: { controllerId: 2, channelId: 'io' },
        }),
      ];
      // The first host flow lookup lists the resource's own nodes, the second the conflicting ones.
      const findNodes = jest.fn().mockResolvedValueOnce(nodes).mockResolvedValueOnce([]);
      const storage = createWagoTestStorage();
      await storage.tables.controllers.insertMany([
        controllerRow({ id: 1, hardwareId: 'broken' }),
        controllerRow({ id: 2, hardwareId: 'healthy' }),
      ]);
      await storage.tables.configurationRevisions.insertMany([
        revisionRow({ controllerId: 1, revision: 1, state: 'applied', snapshot: '{' }),
        revisionRow({
          controllerId: 2,
          revision: 1,
          state: 'applied',
          snapshot: JSON.stringify({
            version: 1,
            physicalPoints: [],
            logicalChannels: [{ id: 'io', capabilities: [] }],
          }),
        }),
      ]);
      const context = {
        storage: storage.storage,
        persistence: storage.persistence,
        hostData: hostDataWithFlows(findNodes),
      } as unknown as PluginContext;
      const service = new WagoDiagnosticsService(context, {
        diagnostics: new WagoDiagnosticsStore(),
      } as unknown as WagoService);

      await expect(service.getResource(1)).resolves.toMatchObject({
        controllers: [
          { controllerId: 1, unavailable: true, references: [] },
          { controllerId: 2, unavailable: false, references: [{ nodeId: 'healthy' }] },
        ],
      });
      expect(findNodes).toHaveBeenLastCalledWith({
        type: 'plugin.wago.command',
        dataIn: { controllerId: [1, 2], channelId: ['io'] },
        limit: 1001,
      });
    });
  }
  {
    it('checkpoints heartbeat persistence while keeping permanent connectivity current', async () => {
      jest.useFakeTimers().setSystemTime(new Date('2026-09-05T12:00:00Z'));
      try {
        const { service, writes } = await heartbeatService();
        const heartbeat = Reflect.get(service, 'onHeartbeat').bind(service) as (
          id: string,
          payload: Buffer,
        ) => Promise<void>;
        const payload = Buffer.from(
          JSON.stringify({
            hardwareId: 'cc100',
            protocolVersion: '1.0.0',
            runtimeVersion: '0.1.0',
            capabilities: ['claim', 'heartbeat', 'configuration-v1'],
          }),
        );
        await heartbeat('cc100', payload);
        jest.advanceTimersByTime(10_000);
        await heartbeat('cc100', payload);
        expect(writes()).toBe(1);
        expect(service.diagnostics.read(1).heartbeatAt).toBe('2026-09-05T12:00:10.000Z');
        jest.advanceTimersByTime(21_000);
        await heartbeat('cc100', payload);
        expect(writes()).toBe(2);
      } finally {
        jest.useRealTimers();
      }
    });
  }
  {
    it('preserves legacy sequence watermarks and metadata changes inside the checkpoint window', async () => {
      jest.useFakeTimers().setSystemTime(new Date('2026-09-05T12:00:00Z'));
      try {
        const { service, storage, writes } = await heartbeatService();
        const send = (sequence: number, runtimeVersion = '0.1.0') =>
          Reflect.get(service, 'onHeartbeat').call(
            service,
            'cc100',
            Buffer.from(
              JSON.stringify({
                hardwareId: 'cc100',
                protocolVersion: '1.0.0',
                runtimeVersion,
                capabilities: ['claim', 'heartbeat', 'configuration-v1'],
                sequence,
              }),
            ),
          );
        await send(100);
        jest.advanceTimersByTime(10_000);
        await send(200);
        jest.advanceTimersByTime(1_000);
        await send(150);
        expect(service.diagnostics.read(1).heartbeatAt).toBe('2026-09-05T12:00:10.000Z');
        expect(writes()).toBe(1);
        await send(201, '0.2.0');
        expect(writes()).toBe(2);
        expect(await storage.tables.controllers.get(1)).toMatchObject({ lastSequence: '201', runtimeVersion: '0.2.0' });
      } finally {
        jest.useRealTimers();
      }
    });
  }

  it('persists stale canonical source time and keeps it stale after API restart', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-09-05T12:00:00Z'));
    try {
      const { service, storage, writes } = await heartbeatService();
      const envelope = { streamId: '00000000-0000-4000-8000-000000000001', sequence: 1 };
      service.diagnostics.ingest(
        1,
        'state',
        Buffer.from(
          JSON.stringify({
            ...envelope,
            timestamp: new Date().toISOString(),
            connected: true,
            revision: 2,
            contentHash: 'a'.repeat(64),
            outputs: {},
          }),
        ),
      );
      const send = (sequence: number) =>
        Reflect.get(service, 'onHeartbeat').call(
          service,
          'cc100',
          Buffer.from(
            JSON.stringify({
              ...envelope,
              sequence,
              timestamp: '2026-09-05T11:58:00.000Z',
              hardwareId: 'cc100',
              pairingCode: 'SECRET',
              protocolVersion: '1.0.0',
              runtimeVersion: '0.1.0',
              capabilities: ['claim', 'heartbeat', 'configuration-v1'],
            }),
          ),
        );
      await send(1);
      jest.advanceTimersByTime(10_000);
      await send(2);
      expect(writes()).toBe(1);
      const stored = await storage.tables.controllers.get(1);
      expect(stored?.lastHeartbeatAt).toBe('2026-09-05T11:58:00.000Z');
      const restarted = await setup(false, { lastHeartbeatAt: stored?.lastHeartbeatAt });
      expect((await restarted.service.get(1)).connectivity).toBe('stale');
      expect((await restarted.service.get(1)).heartbeatFreshness).toBe('stale');
    } finally {
      jest.useRealTimers();
    }
  });

  {
    it.each([42, 2100, 5000, 5001])(
      'persists a canonical heartbeat only within the skew bound (%i ms)',
      async (skew) => {
        jest.useFakeTimers().setSystemTime(new Date('2026-09-05T12:00:00Z'));
        try {
          const { service, storage, writes } = await heartbeatService();
          const heartbeat = Reflect.get(service, 'onHeartbeat').bind(service) as (
            id: string,
            payload: Buffer,
          ) => Promise<void>;
          await heartbeat(
            'cc100',
            Buffer.from(
              JSON.stringify({
                hardwareId: 'cc100',
                pairingCode: 'SECRET',
                protocolVersion: '1.0.0',
                runtimeVersion: '0.1.0',
                capabilities: ['claim', 'heartbeat', 'configuration-v1'],
                timestamp: new Date(Date.now() + skew).toISOString(),
                streamId: '00000000-0000-4000-8000-000000000001',
                sequence: 1,
              }),
            ),
          );
          if (skew <= 5000) {
            expect(writes()).toBe(1);
            expect((await storage.tables.controllers.get(1))?.lastHeartbeatAt).toBe(
              new Date(Date.now() + skew).toISOString(),
            );
          } else {
            expect(writes()).toBe(0);
            expect((await storage.tables.controllers.get(1))?.lastHeartbeatAt).toBeNull();
          }
        } finally {
          jest.useRealTimers();
        }
      },
    );
  }
  const baseSnapshot = {
    version: 1,
    physicalPoints: [],
    logicalChannels: [
      {
        id: 'io',
        profile: 'generic-monitored-input',
        capabilities: ['input', 'output', 'measurement'],
        disconnectPolicy: { mode: 'immediate' },
      },
    ],
  };
  async function setup(missing = false, controllerOverrides = {}, draft: Record<string, unknown> | null = null) {
    const snapshot = baseSnapshot;
    const storage = createWagoTestStorage();
    if (!missing)
      await storage.tables.controllers.insert(
        controllerRow({
          id: 1,
          trustState: 'claimed',
          hardwareId: 'cc100',
          capabilities: '[]',
          pairingCodeHash: 'SECRET',
          ...controllerOverrides,
        }),
      );
    if (draft)
      await storage.tables.configurationDrafts.insert({
        controllerId: 1,
        snapshot: '{}',
        updatedAt: '2026-09-05T12:00:00.000Z',
        ...draft,
      } as never);
    await storage.tables.configurationRevisions.insert(
      revisionRow({
        controllerId: 1,
        revision: 2,
        state: 'applied',
        snapshot: JSON.stringify(snapshot),
        contentHash: 'a'.repeat(64),
      }),
    );
    // The host flow lookup; tests steer its answer through `query.getMany`.
    const query = { getMany: jest.fn().mockResolvedValue([]) };
    const context = {
      storage: storage.storage,
      persistence: storage.persistence,
      hostData: hostDataWithFlows(() => query.getMany()),
    } as unknown as PluginContext;
    const diagnostics = new WagoDiagnosticsStore();
    return {
      service: new WagoDiagnosticsService(context, { diagnostics } as WagoService),
      diagnostics,
      /** Rewrites the applied revision, which is also the latest until a newer one is published. */
      updateRevision: (patch: Record<string, unknown>) =>
        storage.tables.configurationRevisions.update({ controllerId: 1, revision: 2 }, patch as never),
      /** Publishes a newer revision after the applied one. */
      publishRevision: (patch: Record<string, unknown>) =>
        storage.tables.configurationRevisions.insert(
          revisionRow({ controllerId: 1, revision: 3, snapshot: JSON.stringify(snapshot), ...patch }),
        ),
      query,
      snapshot,
    };
  }

  it('reports metadata-only saved draft changes without replacing applied channel projection', async () => {
    const presetProvenance = JSON.stringify({ editor: { names: { io: 'Renamed' }, presets: [] } });
    const { service, updateRevision, snapshot } = await setup(
      false,
      {},
      { snapshot: JSON.stringify(baseSnapshot), presetProvenance },
    );
    await updateRevision({ contentHash: configurationHash(snapshot) });
    expect((await service.get(1)).configuration.draftChanged).toBe(true);
    await updateRevision({ presetProvenance });
    expect((await service.get(1)).configuration.draftChanged).toBe(false);
  });

  it('keeps the applied mapping current after a rejected publication', async () => {
    const { service, publishRevision, query, diagnostics } = await setup();
    diagnostics.ingest(
      1,
      'state',
      Buffer.from(
        JSON.stringify({
          streamId: '00000000-0000-4000-8000-000000000001',
          sequence: 1,
          timestamp: new Date().toISOString(),
          connected: true,
          revision: 2,
          contentHash: 'a'.repeat(64),
          outputs: { io: true },
        }),
      ),
    );
    await publishRevision({
      state: 'rejected',
      snapshot: JSON.stringify({ version: 1, physicalPoints: [], logicalChannels: [] }),
    });
    query.getMany.mockResolvedValue([
      flowNode({
        id: 'node',
        resourceId: 1,
        type: 'plugin.wago.command',
        data: { channelId: 'io', action: 'set', expectedConfigurationRevision: 2 },
      }),
    ]);
    const result = await service.get(1);
    expect(result.references[0].invalid).toBe(false);
    expect(result.channels.map((channel) => channel.id)).toEqual(['io']);
    expect(result.configuration.revisionMismatch).toBe(false);
    expect(result.channels[0].samples[0].current).toBe(true);
    expect(result.channels[0].safeState).toBe('not specified');
  });

  it('only projects rejection summaries matching both latest revision and hash', async () => {
    const { service, diagnostics } = await setup();
    const report = (revision: number, contentHash: string) =>
      diagnostics.ingest(
        1,
        'configuration/reported',
        Buffer.from(JSON.stringify({ revision, contentHash, errors: [{ path: '$', code: 'invalid_timeout' }] })),
      );
    report(1, 'a'.repeat(64));
    expect((await service.get(1)).configuration.rejectionErrors).toEqual([]);
    report(2, 'b'.repeat(64));
    expect((await service.get(1)).configuration.rejectionErrors).toEqual([]);
    report(2, 'a'.repeat(64));
    expect((await service.get(1)).configuration.rejectionErrors).toHaveLength(1);
  });

  it('does not synthesize samples or faults for prototype-named channel IDs', async () => {
    const { service, updateRevision, snapshot, diagnostics } = await setup();
    await updateRevision({
      snapshot: JSON.stringify({
        ...snapshot,
        logicalChannels: ['toString', 'prototype', '__proto__', 'constructor'].map((id) => ({
          ...snapshot.logicalChannels[0],
          id,
        })),
      }),
    });
    const empty = await service.get(1);
    expect(
      empty.channels.every(
        (channel) => channel.samples.length === 0 && channel.fault === null && channel.acknowledgement === null,
      ),
    ).toBe(true);
    diagnostics.ingest(
      1,
      'state',
      Buffer.from('{"outputs":{"toString":true,"prototype":false,"__proto__":true,"constructor":false}}'),
    );
    expect((await service.get(1)).channels.map((channel) => channel.samples[0].value)).toEqual([
      true,
      false,
      true,
      false,
    ]);
  });

  it('returns missing controller as not found', async () => {
    await expect((await setup(true)).service.get(1)).rejects.toThrow('WAGO controller not found');
  });

  it('shows heartbeat-only liveness without inventing connected channel state', async () => {
    const { service, diagnostics } = await setup();
    diagnostics.ingest(
      1,
      'heartbeat',
      Buffer.from(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          streamId: '00000000-0000-4000-8000-000000000001',
          sequence: 1,
        }),
      ),
    );
    const result = await service.get(1);
    expect(result.connectivity).toBe('online');
    expect(result.stateConnected).toBeNull();
    expect(result.channels.every((channel) => !channel.current && channel.samples.length === 0)).toBe(true);
  });

  it('keeps hardware readiness unknown even when applied; surfaces faults and mismatches', async () => {
    const { service, diagnostics } = await setup();
    diagnostics.ingest(1, 'state', Buffer.from(JSON.stringify({ revision: 1, connected: true })));
    diagnostics.ingest(
      1,
      'faults',
      Buffer.from(JSON.stringify({ channelId: 'removed', code: 'device_write_failed', message: 'SECRET' })),
    );
    const result = await service.get(1);
    expect(result.hardwareReadiness).toBe('unknown');
    expect(result.connectivity).toBe('stale');
    expect(result.configuration.revisionMismatch).toBe(true);
    expect(result.faults[0].channelId).toBe('removed');
    expect(JSON.stringify(result)).not.toContain('SECRET');
  });

  it('gates canonical channel current status on connection, source state, revisions and faults', async () => {
    const { service, diagnostics } = await setup();
    const streamId = '00000000-0000-4000-8000-000000000001';
    const send = (kind: string, sequence: number, extra: Record<string, unknown>) =>
      diagnostics.ingest(
        1,
        kind,
        Buffer.from(JSON.stringify({ timestamp: new Date().toISOString(), streamId, sequence, ...extra })),
      );
    const state = (sequence: number, extra: Record<string, unknown> = {}) =>
      send('state', sequence, {
        connected: true,
        revision: 2,
        contentHash: 'a'.repeat(64),
        inputs: { io: true },
        outputs: { io: false },
        ...extra,
      });
    state(1);
    send('measurements', 1, { channelId: 'io', unit: 'millipercent', value: 42000, kind: 'live' });
    let result = await service.get(1);
    expect(result.channels[0].samples.map((value) => value.kind)).toEqual(['input', 'output', 'measurement']);
    expect(result.channels[0].current).toBe(true);
    send('measurements', 2, { channelId: 'io', unit: 'milliwatt-hour', value: 123, kind: 'cumulative' });
    expect(
      (await service.get(1)).channels[0].samples
        .filter((sample) => sample.kind === 'measurement')
        .map((sample) => sample.measurementKind),
    ).toEqual(['live', 'cumulative']);
    expect(result.hardwareReadiness).toBe('unknown');
    state(2, { connected: false });
    result = await service.get(1);
    expect(result.connectivity).toBe('disconnected');
    expect(result.channels[0].current).toBe(false);
    state(3, { inputs: {}, outputs: {} });
    expect((await service.get(1)).channels[0].samples).toEqual([]);
    state(4, { revision: 3 });
    expect(
      (await service.get(1)).channels[0].samples.every(
        (sample) => !sample.current && sample.availabilityReason === 'configuration-mismatch',
      ),
    ).toBe(true);
    state(5, { contentHash: 'b'.repeat(64) });
    expect((await service.get(1)).configuration.revisionMismatch).toBe(true);
    state(6);
    expect(state(999, { readiness: { hardwareAvailable: 'true' } })).toBe(false);
    state(7, { readiness: { hardwareAvailable: false } });
    expect(
      (await service.get(1)).channels[0].samples.every(
        (sample) => !sample.current && sample.availabilityReason === 'hardware-unavailable',
      ),
    ).toBe(true);
    state(8, { readiness: { hardwareAvailable: true } });
    expect((await service.get(1)).hardwareReadiness).toBe('unknown');
    send('faults', 1, { channelId: 'io', code: 'device_write_failed', message: 'SECRET' });
    result = await service.get(1);
    expect(
      result.channels[0].samples.every((sample) => !sample.current && sample.availabilityReason === 'recent-fault'),
    ).toBe(true);
    expect(JSON.stringify(result)).not.toContain('SECRET');
  });

  it('lists disabled channels separately, without samples, and before the 256-channel cut', async () => {
    const { service, updateRevision, snapshot, diagnostics } = await setup();
    const channel = { ...snapshot.logicalChannels[0], capabilities: ['measurement'] };
    const channels = [
      ...Array.from({ length: 300 }, (_, index) => ({ ...channel, id: `off-${index}`, enabled: false })),
      ...Array.from({ length: 256 }, (_, index) => ({ ...channel, id: `on-${index}` })),
    ];
    await updateRevision({ snapshot: JSON.stringify({ ...snapshot, logicalChannels: channels }) });
    // A stray sample for a disabled channel, e.g. from before it was disabled, is never shown.
    diagnostics.ingest(1, 'measurements', Buffer.from(JSON.stringify({ channelId: 'off-0', value: 1, unit: 'watt' })));
    const result = await service.get(1);
    expect(result.channels).toHaveLength(256);
    expect(result.channels.every((item) => item.id.startsWith('on-'))).toBe(true);
    // Exactly these keys for every entry: no samples, fault or other diagnostics leak in.
    expect(result.disabledChannels).toStrictEqual(
      Array.from({ length: 300 }, (_, index) => ({
        id: `off-${index}`,
        profile: 'generic-monitored-input',
        capabilities: ['measurement'],
        availability: 'disabled',
      })),
    );
  });

  it('keeps an on-change measurement current across a 30 s keepalive gap', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-09-05T12:00:00Z'));
    try {
      const { service, diagnostics } = await setup();
      const streamId = '00000000-0000-4000-8000-000000000001';
      const sequences: Record<string, number> = {};
      const send = (kind: string, extra: Record<string, unknown>) =>
        diagnostics.ingest(
          1,
          kind,
          Buffer.from(
            JSON.stringify({
              timestamp: new Date().toISOString(),
              streamId,
              sequence: (sequences[kind] = (sequences[kind] ?? 0) + 1),
              ...extra,
            }),
          ),
        );
      const tick = () => {
        send('heartbeat', {});
        send('state', { connected: true, revision: 2, contentHash: 'a'.repeat(64), inputs: {}, outputs: {} });
      };
      const measurement = () => send('measurements', { channelId: 'io', unit: 'milliwatt', value: 5000, kind: 'live' });
      const current = async () =>
        (await service.get(1)).channels[0].samples.find((sample) => sample.kind === 'measurement');
      tick();
      measurement();
      // Heartbeats and state keep coming every 10 s; the unchanged measurement only every 30 s.
      for (let second = 10; second <= 120; second += 10) {
        jest.setSystemTime(Date.parse('2026-09-05T12:00:00Z') + second * 1000);
        tick();
        if (second % 30 === 0) measurement();
        expect(await current()).toMatchObject({ current: true, availabilityReason: 'current', value: 5000 });
      }
    } finally {
      jest.useRealTimers();
    }
  });

  it('never calls legacy samples current even with an applied revision and recent heartbeat', async () => {
    const { service, diagnostics } = await setup();
    diagnostics.ingest(1, 'heartbeat', Buffer.from('{}'));
    diagnostics.ingest(
      1,
      'state',
      Buffer.from(JSON.stringify({ connected: true, revision: 2, outputs: { io: true }, inputs: { io: false } })),
    );
    const result = await service.get(1);
    expect(result.channels[0].samples.every((sample) => sample.sourceFreshness === 'missing')).toBe(true);
    expect(result.channels[0].current).toBe(false);
    expect(result.hardwareReadiness).toBe('unknown');
  });
});
