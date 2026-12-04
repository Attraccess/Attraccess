import { randomUUID } from 'node:crypto';
import { MatterConnectionService } from '../connection/connection.service';
import { MatterSettingsService } from '../connection/settings.service';
import { FakeSidecar, TOKEN } from '../testing/fake-sidecar.test-utils';
import { createHarness, endpoint, node, type Harness } from '../testing/devices-harness.test-utils';
import { MatterFabricGuard } from '../fabric/guard';
import { DeviceAuditService } from './audit.service';
import { MAX_PENDING_EVENTS, MatterIngestionService } from './ingestion.service';
import { MatterReconciliationService } from './reconciliation.service';
import { MatterStateService } from './state.service';

async function until(predicate: () => boolean | Promise<boolean>, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;
  while (!(await predicate())) {
    if (Date.now() > deadline) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe('Matter device ingestion over a real sidecar connection', () => {
  let h: Harness;
  let fake: FakeSidecar;
  let connection: MatterConnectionService;
  let ingestion: MatterIngestionService;
  let reconciliation: MatterReconciliationService;
  let state: MatterStateService;

  const start = async (inventory: FakeSidecar['inventory']) => {
    h = await createHarness();
    fake = await FakeSidecar.start();
    fake.inventory = inventory;
    const settings = new MatterSettingsService(h.context);
    await settings.save({ url: fake.url, credential: TOKEN }, 1);
    connection = new MatterConnectionService(h.context, settings);
    state = new MatterStateService(h.context, h.bus);
    reconciliation = new MatterReconciliationService(
      h.context,
      connection,
      new DeviceAuditService(h.context),
      new MatterFabricGuard(),
      h.bus,
    );
    ingestion = new MatterIngestionService(h.context, connection, reconciliation, state);
    ingestion.onModuleInit();
    await connection.onModuleInit();
  };
  afterEach(async () => {
    ingestion?.onModuleDestroy();
    connection?.onModuleDestroy();
    await fake?.stop();
    await h?.close();
  });

  it('reports skipped_unavailable against a sidecar without inventory, and changes nothing', async () => {
    await start(null);
    await until(async () => (await reconciliation.status()).lastResult !== null);
    expect(await reconciliation.status()).toMatchObject({
      lastResult: 'skipped_unavailable',
      lastSummary: { changeCount: 0 },
    });
    expect(fake.requests.map((r) => r.path)).not.toContain('/v1/nodes');
    expect(await h.rows('plugin_matter_nodes')).toEqual([]);
  });

  it('reconciles when connected and applies device.state and command.outcome events', async () => {
    await start({ authoritative: true, fabricId: '1', nodes: [node('5', { endpoints: [endpoint(1, [0x0006])] })] });
    await until(async () => (await reconciliation.status()).lastResult === 'applied');
    const endpointRow = await h.one('endpoints', { endpointId: 1 });
    await until(() => fake.sockets.size > 0);

    const requestId = randomUUID();
    await state.recordRequest({
      endpointRef: endpointRow.id,
      stateKey: 'onOff.onOff',
      clusterId: 6,
      commandId: 1,
      value: true,
      requestedBy: 7,
      requestId,
    });
    fake.broadcast(
      fake.commandOutcome({
        requestId,
        outcome: 'accepted',
        acceptedAt: new Date().toISOString(),
        reportedAt: null,
        nodeId: '5',
        endpointId: 1,
      }),
    );
    fake.broadcast(
      fake.deviceState({
        nodeId: '5',
        endpointId: 1,
        clusterId: 6,
        attributeId: 0,
        value: true,
        observedAt: new Date(Date.now() + 1_000).toISOString(),
        source: 'subscription_report',
      }),
    );
    // A payload that does not match its type is dropped by the contract check, not applied.
    fake.broadcast(fake.deviceState({ nodeId: '5' }));
    // The state row exists from the request on; wait for the events to resolve the command.
    await until(async () => (await state.read(endpointRow.id))[0]?.command.state === 'reported');
    await ingestion.idle();
    const [entry] = await state.read(endpointRow.id, Date.now() + 2_000);
    expect(entry).toMatchObject({ command: { state: 'reported' }, confirmed: true, reported: { value: true } });
    expect(h.audit).toHaveBeenCalledTimes(1);
    expect(h.actions()).toEqual(['matter.node_quarantined']);
  });

  it('stores the stream position after applying events and resumes from it after a plugin restart', async () => {
    await start({ authoritative: true, fabricId: '1', nodes: [node('5', { endpoints: [endpoint(1, [0x0006])] })] });
    await until(async () => (await reconciliation.status()).lastResult === 'applied');
    await until(() => fake.sockets.size > 0);
    fake.broadcast(
      fake.nextEvent({
        type: 'device.state',
        payload: {
          fabricId: '1',
          nodeId: '5',
          endpointId: 1,
          clusterId: 6,
          attributeId: 0,
          value: true,
          observedAt: new Date().toISOString(),
          source: 'subscription_report',
        },
      }),
    );
    await until(async () => (await h.tables.streamPosition.get(1))?.cursor != null);
    await ingestion.idle();
    const stored = (await h.tables.streamPosition.get(1))?.cursor as string;

    // The plugin restarts: a new connection over the same storage resumes from the stored cursor.
    ingestion.onModuleDestroy();
    connection.onModuleDestroy();
    const resumesBefore = fake.resumes.length;
    const settings = new MatterSettingsService(h.context);
    connection = new MatterConnectionService(h.context, settings);
    ingestion = new MatterIngestionService(h.context, connection, reconciliation, state);
    ingestion.onModuleInit();
    await connection.onModuleInit();
    await until(() => fake.resumes.length > resumesBefore);
    expect(fake.resumes[resumesBefore]).toEqual({ cursor: stored });
  });

  it('stores the head of a freshly started stream before any event, so a restart resumes in that stream', async () => {
    await start({ authoritative: true, fabricId: '1', nodes: [node('5')] });
    await until(async () => (await h.tables.streamPosition.get(1))?.cursor != null);
    expect((await h.tables.streamPosition.get(1))?.cursor).toMatch(new RegExp(`^${fake.streamInstanceId}\\.`));
  });

  it('reconciles after a successful commissioning, and not for other progress', async () => {
    await start({ authoritative: true, fabricId: '1', nodes: [node('5')] });
    await until(async () => (await reconciliation.status()).lastResult === 'applied');
    await until(() => fake.sockets.size > 0);
    const lists = () => fake.requests.filter((r) => r.path === '/v1/nodes').length;
    const before = lists();
    fake.inventory = { authoritative: true, fabricId: '1', nodes: [node('5'), node('6')] };
    fake.broadcast(fake.nextEvent({ type: 'commissioning.progress', payload: { state: 'running' } }));
    fake.broadcast(fake.nextEvent({ type: 'commissioning.progress', payload: { state: 'succeeded' } }));
    await until(async () => (await h.tables.nodes.count()) === 2);
    expect(lists()).toBe(before + 1);
  });

  it('reconciles when the sidecar sends reconciliation-required', async () => {
    await start({ authoritative: true, fabricId: '1', nodes: [node('5')] });
    await until(async () => (await reconciliation.status()).lastResult === 'applied');
    await until(() => fake.sockets.size > 0);
    fake.inventory = { authoritative: true, fabricId: '1', nodes: [node('5'), node('6')] };
    fake.onResume = (socket) => {
      fake.onResume = null;
      socket.send(
        JSON.stringify({
          type: 'reconciliation-required',
          reason: 'evicted',
          snapshot: 'unavailable',
          streamInstanceId: fake.streamInstanceId,
        }),
      );
    };
    fake.killSockets();
    await until(async () => (await h.tables.nodes.count()) === 2, 10_000);
  });

  it('drops events beyond the queue bound, counts them and reconciles for what it missed', async () => {
    await start(null);
    const requested = jest.spyOn(reconciliation, 'request').mockResolvedValue(undefined as never);
    // The bound is about memory, not the database: hold the writes and count what was handed over.
    let applied = 0;
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    jest.spyOn(state, 'ingest').mockImplementation(async (events) => {
      await held;
      applied += events.length;
    });
    const enqueue = (ingestion as unknown as { enqueue: (event: unknown) => void }).enqueue.bind(ingestion);
    const event = fake.deviceState({
      nodeId: '5',
      endpointId: 1,
      clusterId: 6,
      attributeId: 0,
      value: true,
      observedAt: new Date().toISOString(),
      source: 'read',
    });
    for (let i = 0; i < MAX_PENDING_EVENTS + 5; i += 1) enqueue({ event });
    // The first batch is already on its way to the database, so it no longer waits in the queue.
    expect(state.stats.dropped).toBe(4);
    release();
    await ingestion.idle();
    expect(applied + state.stats.dropped).toBe(MAX_PENDING_EVENTS + 5);
    // The stored cursor moved past the dropped events, so a restart would not replay them: values and events are
    // fetched again instead.
    await until(() => requested.mock.calls.some(([, options]) => options?.trigger === 'missed_sequence'));
  });

  it('reconciles again after the stream reconnects', async () => {
    await start({ authoritative: true, fabricId: '1', nodes: [node('5')] });
    await until(async () => (await reconciliation.status()).lastResult === 'applied');
    fake.inventory = { authoritative: true, fabricId: '1', nodes: [node('5'), node('6')] };
    // A dropped stream reconnects, and every reconnect reconciles.
    fake.killSockets();
    await until(async () => (await h.tables.nodes.count()) === 2, 10_000);
  });
});
