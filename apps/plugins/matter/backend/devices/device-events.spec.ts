import type {
  DeviceStatePayload,
  DeviceEventPayload,
  EventReadResult,
  NodeHealth,
  NodeStateSnapshot,
} from '@attraccess/matter-contract';
import type { MatterConnectionService } from '../connection/connection.service';
import { createHarness, endpoint, inventory, node, type Harness } from '../testing/devices-harness.test-utils';
import type { MatterDeviceEvent } from './change-bus';
import { HEALTH_AUDIT_WINDOW_MS, MatterDeviceEventService } from './device-events.service';
import { MatterReconciliationService } from './reconciliation.service';
import { MatterRecoveryService } from './recovery.service';
import { MatterFabricGuard } from '../fabric/guard';
import { DeviceAuditService } from './audit.service';

const DOOR_LOCK = 0x0101;
const LOCK_OPERATION = 2;
const T0 = Date.parse('2026-12-01T12:00:00.000Z');
const at = (ms: number) => new Date(T0 + ms).toISOString();

const lockNode = () =>
  node('5', {
    endpoints: [endpoint(0, [0x0028]), endpoint(1, [DOOR_LOCK])],
    administrators: [
      { fabricIndex: 1, vendorId: 4_937, fabricLabel: 'Home', isOwn: false },
      { fabricIndex: 2, vendorId: 65_521, fabricLabel: 'Attraccess', isOwn: true },
    ],
  });

const lockEvent = (eventNumber: number, extra: Partial<DeviceEventPayload> = {}): DeviceEventPayload => ({
  fabricId: '1',
  nodeId: '5',
  endpointId: 1,
  clusterId: DOOR_LOCK,
  eventId: LOCK_OPERATION,
  eventNumber: String(eventNumber),
  priority: 'critical',
  deviceTimestamp: at(eventNumber),
  systemTimestampMs: null,
  receivedAt: at(eventNumber),
  data: { lockOperationType: 1, operationSource: 3, userIndex: 1 },
  source: 'subscription',
  ...extra,
});

const LOST = { connectionState: 'reconnecting', subscriptionActive: false, maxIntervalSec: null } as const;

const report = (extra: Partial<NodeHealth> = {}): NodeHealth => ({
  fabricId: '1',
  nodeId: '5',
  connectionState: 'connected',
  subscriptionActive: true,
  maxIntervalSec: 60,
  intermittent: false,
  icd: null,
  lastReportAt: at(0),
  lastAliveAt: at(0),
  maxEventNumber: null,
  reason: 'subscription_established',
  changedAt: at(0),
  ...extra,
});

type Recorded = { action: string; principal: unknown; outcome: string; details: Record<string, unknown> };

describe('Matter device events, health and Actuation History', () => {
  let h: Harness;
  let events: MatterDeviceEventService;
  let published: MatterDeviceEvent[];
  const recorded = () => h.audit.mock.calls.map((call) => (call as unknown as [Recorded])[0]);
  const history = () => recorded().filter((entry) => entry.action !== 'matter.node_quarantined');

  beforeEach(async () => {
    h = await createHarness();
    const connectionService = { connection: h.sidecar } as unknown as MatterConnectionService;
    events = new MatterDeviceEventService(h.context, connectionService, h.bus, new DeviceAuditService(h.context));
    published = [];
    h.bus.deviceEvents.subscribe((event) => published.push(event));
    await h.reconcile(inventory('1', [lockNode()]));
    h.audit.mockClear();
  });

  const nodeRef = async () => (await h.liveNode('5')).id;
  const healthRow = async () => h.tables.nodeHealth.get(await nodeRef());

  describe('the dedup ledger', () => {
    it('applies an event once, whether it arrives live, replayed or recovered, with a stable ID', async () => {
      await events.ingestEvent(lockEvent(10), at(10));
      await events.ingestEvent(lockEvent(10), at(11));
      await events.ingestEvent(lockEvent(10, { source: 'read' }), at(12), 1n);
      expect(history().map((entry) => entry.action)).toEqual(['matter.lock_operated']);
      expect(published).toHaveLength(1);
      expect(published[0]).toMatchObject({ id: 'event:1:5:10', observation: 'live', nodeRef: await nodeRef() });
      expect(events.stats.duplicates).toBe(2);
    });

    it('records observed actuations as the system with their origin, the device time and the event number', async () => {
      await events.ingestEvent(lockEvent(10), at(10));
      const [entry] = history();
      expect(entry.principal).toEqual({ kind: 'system' });
      expect(entry.details).toMatchObject({
        nodeRef: await nodeRef(),
        category: 'security',
        origin: 'keypad',
        observation: 'live',
        eventNumber: '10',
        deviceTimestamp: at(10),
        lockOperationType: 1,
      });
    });

    it('keeps the per-node maximum for out-of-order events and audits a late live event once', async () => {
      await events.ingestEvent(lockEvent(12), at(12));
      await events.ingestEvent(lockEvent(11), at(13));
      expect((await healthRow())?.lastEventNumber).toBe('12');
      expect(history()).toHaveLength(2);
    });

    it('stores priming events that predate the baseline in the ledger without auditing them', async () => {
      await events.ingestEvent(lockEvent(3, { priming: true }), at(3));
      expect(history()).toEqual([]);
      expect(published[0]?.observation).toBe('priming');
      // Above the baseline, a priming event is history the plugin had not seen yet.
      await events.ingestEvent(lockEvent(4, { priming: true }), at(4));
      expect(history()).toMatchObject([{ action: 'matter.lock_operated', details: { observation: 'recovered' } }]);
    });

    it('records an external lock state change reported by the device as the system, through the real state key', async () => {
      events.onModuleInit();
      try {
        const lockState = (value: number, ms: number) =>
          h.state.ingestReport(
            {
              nodeId: '5',
              endpointId: 1,
              clusterId: DOOR_LOCK,
              attributeId: 0,
              value,
              observedAt: at(ms),
              source: 'subscription_report',
            },
            at(ms),
          );
        await lockState(1, 0);
        await lockState(2, 1_000);
        await new Promise((resolve) => setImmediate(resolve));
        const changed = history().filter((entry) => entry.action === 'matter.lock_state_changed');
        expect(changed).toHaveLength(1);
        expect(changed[0]).toMatchObject({
          principal: { kind: 'system' },
          details: { category: 'security', lockState: 2, previousLockState: 1 },
        });
      } finally {
        events.onModuleDestroy();
      }
    });

    it('records another ecosystem gaining or losing access from the fabric count, after the first value', async () => {
      const requested: [string, string[]][] = [];
      events.onReconcileNeeded((trigger, nodeRefs) => requested.push([trigger, nodeRefs]));
      const fabrics = (value: number, ms: number, extra: Partial<DeviceStatePayload> = {}) =>
        events.ingestCommissionedFabrics(
          {
            fabricId: '1',
            nodeId: '5',
            endpointId: 0,
            clusterId: 0x003e,
            attributeId: 3,
            value,
            observedAt: at(ms),
            source: 'subscription_report',
            ...extra,
          },
          at(ms),
        );
      await fabrics(1, 0);
      await fabrics(1, 1);
      expect(history()).toEqual([]);
      await fabrics(2, 2);
      await fabrics(1, 3, { source: 'read' });
      expect(history().map((entry) => [entry.details.change, entry.details.observation, entry.principal])).toEqual([
        ['fabric_added', 'live', { kind: 'system' }],
        ['fabric_removed', 'recovered', { kind: 'system' }],
      ]);
      expect(history()[0].details).toMatchObject({ origin: 'external_fabric', commissionedFabrics: 2 });
      // A live change refreshes the device's administrator list; the recovered one came from a reconciliation.
      expect(requested).toEqual([['administrators_changed', [await nodeRef()]]]);
    });

    it('records one command outcome per request and outcome, with the requester as a detail only', async () => {
      const endpointRow = await h.one('endpoints', { nodeRef: await nodeRef(), endpointId: 1 });
      await h.state.recordRequest({
        endpointRef: endpointRow.id,
        stateKey: 'lockState',
        clusterId: DOOR_LOCK,
        commandId: 0,
        value: 1,
        requestedBy: 7,
        requestId: '00000000-0000-4000-8000-000000000001',
      });
      const outcome = {
        requestId: '00000000-0000-4000-8000-000000000001',
        outcome: 'failed' as const,
        acceptedAt: null,
        reportedAt: null,
        fabricId: '1',
        nodeId: '5',
        endpointId: 1,
        failureCode: 'busy',
      };
      await events.ingestOutcome(outcome, at(1));
      await events.ingestOutcome(outcome, at(2));
      await events.ingestOutcome({ ...outcome, outcome: 'accepted' }, at(3));
      expect(history()).toMatchObject([
        {
          action: 'matter.command_outcome',
          principal: { kind: 'system' },
          outcome: 'failed',
          details: { origin: 'attraccess_command', requestedBy: 7, failure: 'busy' },
        },
      ]);
    });

    it('applies a stream batch by type and returns only the events that failed', async () => {
      const failing = report({ nodeId: '5' });
      jest.spyOn(events, 'ingestHealth').mockRejectedValueOnce(new Error('database busy'));
      const fabricsApplied = jest.spyOn(events, 'ingestCommissionedFabrics');
      const outcomeApplied = jest.spyOn(events, 'ingestOutcome');
      const fabrics: DeviceStatePayload = {
        fabricId: '1',
        nodeId: '5',
        endpointId: 0,
        clusterId: 0x003e,
        attributeId: 3,
        value: 1,
        observedAt: at(1),
        source: 'subscription_report',
      };
      const outcome = {
        requestId: '00000000-0000-4000-8000-000000000002',
        outcome: 'failed' as const,
        acceptedAt: null,
        reportedAt: null,
        fabricId: '1',
        nodeId: '5',
        endpointId: 1,
        failureCode: 'busy',
      };
      const failed = await events.ingest([
        { type: 'device.event', payload: lockEvent(10), receivedAt: at(10) },
        { type: 'subscription.report', payload: failing, receivedAt: at(11) },
        { type: 'device.state', payload: fabrics, receivedAt: at(12) },
        { type: 'command.outcome', payload: outcome, receivedAt: at(13) },
      ]);
      expect(failed).toEqual([{ type: 'subscription.report', payload: failing, receivedAt: at(11) }]);
      expect(history().map((entry) => entry.action)).toEqual(['matter.lock_operated']);
      expect(fabricsApplied).toHaveBeenCalledWith(fabrics, at(12));
      expect(outcomeApplied).toHaveBeenCalledWith(outcome, at(13));
      expect((await healthRow())?.lastEventNumber).toBe('10');
    });
  });

  describe('health', () => {
    beforeEach(() => jest.useFakeTimers({ now: T0, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] }));
    afterEach(() => jest.useRealTimers());

    it('becomes reachable on an active subscription, stale after its window and unreachable when lost', async () => {
      await events.ingestHealth(report(), at(0));
      expect(await healthRow()).toMatchObject({ healthState: 'reachable', maxIntervalSec: 60 });
      await events.sweep(T0 + 90_001);
      expect((await healthRow())?.healthState).toBe('stale');
      await events.ingestHealth(report({ connectionState: 'disconnected', subscriptionActive: false }), at(100_000));
      expect((await healthRow())?.healthState).toBe('unreachable');
      await events.ingestHealth(report({ lastAliveAt: at(110_000), reason: 'subscription_established' }), at(110_000));
      expect((await healthRow())?.healthState).toBe('reachable');
      expect(history().map((entry) => entry.details.transition)).toEqual(['unreachable', 'recovered']);
      expect(history().every((entry) => entry.details.category === 'operational')).toBe(true);
    });

    it('keeps judging a lost node by its last negotiated interval, not the default window', async () => {
      await events.ingestHealth(report(), at(0));
      // The sidecar no longer knows an interval once the subscription is gone.
      const lost = { connectionState: 'reconnecting', subscriptionActive: false, maxIntervalSec: null } as const;
      await events.ingestHealth(report({ ...lost, reason: 'subscription_lost' }), at(1000));
      await events.sweep(T0 + 89_000);
      expect(await healthRow()).toMatchObject({ healthState: 'reachable', maxIntervalSec: 60 });
      await events.sweep(T0 + 90_001);
      expect((await healthRow())?.healthState).toBe('unreachable');
      expect(history().map((entry) => entry.details.transition)).toEqual(['unreachable']);
    });

    it("records nothing of Attraccess's own removal: the device leaving and going offline are the removal", async () => {
      const leave = (n: number) =>
        lockEvent(n, { endpointId: 0, clusterId: 0x0028, eventId: 2, data: { fabricIndex: 1 } });
      await events.ingestHealth(report(), at(0));
      const ref = await nodeRef();
      const departed = h.bus.expectDeparture(ref);
      await events.ingestEvent(leave(40), at(1000));
      await events.ingestHealth(report({ ...LOST, reason: 'peer_left' }), at(1001));
      expect((await healthRow())?.healthState).toBe('unreachable');
      expect(history()).toEqual([]);
      departed();
      // Without a removal of Attraccess in flight, a device leaving is news.
      await events.ingestEvent(leave(41), at(2000));
      expect(history().map((entry) => entry.details.change)).toEqual(['node_left']);
    });

    it('writes no health entry for a removed node, however long it stays silent', async () => {
      await events.ingestHealth(report(), at(0));
      await h.tables.nodes.update({ nodeId: '5' }, { lifecycleState: 'removed' });
      await events.sweep(T0 + 600_000);
      expect(history()).toEqual([]);
    });

    it('shows a sleeping ICD as sleeping, not offline, and never audits it', async () => {
      const icd = {
        operatingMode: 'lit' as const,
        idleModeDurationSec: 3600,
        activeModeDurationMs: 300,
        checkInRegistered: true,
        sessionIdleIntervalMs: null,
        sessionActiveIntervalMs: null,
      };
      await events.ingestHealth(
        report({ connectionState: 'disconnected', subscriptionActive: false, intermittent: true, icd }),
        at(0),
      );
      await events.sweep(T0 + 3_000_000);
      expect((await healthRow())?.healthState).toBe('sleeping');
      expect(history()).toEqual([]);
    });

    it("does not judge a node by facts from before a reconnect: the plugin's downtime is not the device's silence", async () => {
      await events.ingestHealth(report(), at(0));
      expect((await healthRow())?.healthState).toBe('reachable');
      // The plugin restarts (or the sidecar link drops) and comes back ten minutes later.
      h.sidecar.since = at(600_000);
      await events.sweep(T0 + 600_000);
      expect((await healthRow())?.healthState).toBe('unknown');
      await events.ingestHealth(report({ lastAliveAt: at(600_500) }), at(600_500));
      expect((await healthRow())?.healthState).toBe('reachable');
      expect(history()).toEqual([]);
    });

    it('records the recovery of a node that was unreachable before a sidecar outage and reachable after it', async () => {
      await events.ingestHealth(report({ connectionState: 'disconnected', subscriptionActive: false }), at(0));
      await events.sweep(T0 + 90_001);
      expect((await healthRow())?.healthState).toBe('unreachable');
      // The sidecar restarts: nothing is known for a while, then the node is back.
      h.sidecar.since = at(100_000);
      await events.sweep(T0 + 100_000);
      expect(await healthRow()).toMatchObject({ healthState: 'unknown', knownHealthState: 'unreachable' });
      await events.ingestHealth(report({ lastAliveAt: at(100_500) }), at(100_500));
      expect(await healthRow()).toMatchObject({ healthState: 'reachable', lastRecoveredAt: at(100_500) });
      expect(history().map((entry) => [entry.details.transition, entry.details.previousHealthState])).toEqual([
        ['unreachable', 'reachable'],
        ['recovered', 'unreachable'],
      ]);
    });

    it('does not repeat a fault that lasts through a sidecar outage', async () => {
      await events.ingestHealth(report(), at(0));
      await events.ingestEvent(lockEvent(20, { eventId: 0, data: { alarmCode: 0 } }), at(1));
      h.sidecar.since = at(HEALTH_AUDIT_WINDOW_MS + 1);
      await events.sweep(T0 + HEALTH_AUDIT_WINDOW_MS + 1);
      expect((await healthRow())?.healthState).toBe('unknown');
      await events.ingestHealth(
        report({ lastAliveAt: at(HEALTH_AUDIT_WINDOW_MS + 2) }),
        at(HEALTH_AUDIT_WINDOW_MS + 2),
      );
      expect((await healthRow())?.healthState).toBe('faulted');
      expect(history().filter((entry) => entry.details.transition === 'faulted')).toHaveLength(1);
    });

    it('lets a sweep write only the derived health, never undoing facts a report stored since its read', async () => {
      await events.ingestHealth(report(), at(0));
      const ref = await nodeRef();
      // A report lands after the sweep read the rows: the sweep re-reads the row it writes.
      const find = h.tables.nodeHealth.find.bind(h.tables.nodeHealth);
      jest.spyOn(h.tables.nodeHealth, 'find').mockImplementationOnce(async (...args) => {
        const rows = await find(...(args as Parameters<typeof find>));
        await h.tables.nodeHealth.update({ nodeRef: ref }, { recoverFrom: '7', commissionedFabrics: 3 });
        return rows;
      });
      await events.sweep(T0 + 90_001);
      expect(await healthRow()).toMatchObject({ healthState: 'stale', recoverFrom: '7', commissionedFabrics: 3 });
    });

    it('writes nothing in a sweep that changes no health', async () => {
      await events.ingestHealth(report(), at(0));
      const before = await healthRow();
      await events.sweep(T0 + 10_000);
      expect((await healthRow())?.updatedAt).toBe(before?.updatedAt);
    });

    it('writes nothing for reconnects inside the silence window (resubscribes, a new node)', async () => {
      const reconnecting = report({ connectionState: 'reconnecting', subscriptionActive: false, maxIntervalSec: null });
      for (let i = 0; i < 3; i += 1) {
        await events.ingestHealth(reconnecting, at(i * 2000));
        await events.ingestHealth(report({ lastAliveAt: at(i * 2000 + 1000) }), at(i * 2000 + 1000));
      }
      expect(history()).toEqual([]);
      expect((await healthRow())?.lastRecoveredAt).toBeNull();
    });

    it('rate-limits a flapping link to one entry per transition and window', async () => {
      const lost = report({ connectionState: 'disconnected', subscriptionActive: false, reason: 'check_in_missed' });
      for (let i = 0; i < 3; i += 1) {
        await events.ingestHealth(lost, at(i * 2000));
        await events.ingestHealth(report({ lastAliveAt: at(i * 2000 + 1000) }), at(i * 2000 + 1000));
      }
      expect(history().map((entry) => entry.details.transition)).toEqual(['unreachable', 'recovered']);
      await events.ingestHealth(lost, at(HEALTH_AUDIT_WINDOW_MS + 1));
      expect(history()).toHaveLength(3);
    });

    it('is faulted while a lock is jammed and recovers with the next completed operation', async () => {
      await events.ingestHealth(report(), at(0));
      await events.ingestEvent(lockEvent(20, { eventId: 0, data: { alarmCode: 0 } }), at(1));
      expect(await healthRow()).toMatchObject({ healthState: 'faulted', faultCode: 'lock_jammed' });
      await events.ingestEvent(lockEvent(21), at(2));
      expect((await healthRow())?.healthState).toBe('reachable');
      expect(history().map((entry) => entry.details.transition ?? entry.action)).toEqual([
        'matter.lock_alarm',
        'faulted',
        'matter.lock_operated',
        'recovered',
      ]);
    });

    it('marks a lost subscription for recovery and asks for a reconciliation when it comes back', async () => {
      const requested: [string, string[]][] = [];
      events.onReconcileNeeded((trigger, nodeRefs) => requested.push([trigger, nodeRefs]));
      await events.ingestHealth(report(), at(0));
      await events.ingestEvent(lockEvent(30), at(1));
      await events.ingestHealth(report({ connectionState: 'reconnecting', subscriptionActive: false }), at(2));
      expect(await healthRow()).toMatchObject({ recoverFrom: '31', unobservedSince: at(2) });
      await events.ingestHealth(report(), at(3));
      await events.ingestHealth(report({ reason: 'node_restarted' }), at(4));
      // The reason stays on later reports and snapshots of the same restart: one reconciliation, not one per report.
      await events.ingestHealth(report({ reason: 'node_restarted', lastAliveAt: at(5) }), at(5));
      await events.ingestHealth(report({ reason: 'node_restarted', changedAt: at(6) }), at(6));
      expect(requested).toEqual([
        ['subscription_reestablished', [await nodeRef()]],
        ['node_restarted', [await nodeRef()]],
        ['node_restarted', [await nodeRef()]],
      ]);
    });
  });

  describe('reconciliation with recovery', () => {
    let reconciliation: MatterReconciliationService;
    let snapshot: NodeStateSnapshot[];
    let reads: ((eventMin: string) => EventReadResult) | undefined;

    beforeEach(async () => {
      const connectionService = { connection: h.sidecar } as unknown as MatterConnectionService;
      const recovery = new MatterRecoveryService(h.context, connectionService, h.state, events);
      reconciliation = new MatterReconciliationService(
        h.context,
        connectionService,
        new DeviceAuditService(h.context),
        new MatterFabricGuard(),
        h.bus,
        recovery,
      );
      snapshot = [];
      reads = undefined;
      h.sidecar.list = inventory('1', [lockNode()]);
      h.sidecar.handlers['nodes.state.list'] = () => ({ fabricId: '1', nodes: snapshot });
      h.sidecar.handlers['nodes.events.read'] = (options) => {
        if (!reads) throw new Error('no read expected');
        return reads((options.body as { eventMin: string }).eventMin);
      };
      await events.ingestHealth(report(), at(0));
      await events.ingestEvent(lockEvent(40), at(1));
      h.audit.mockClear();
    });

    const read = (eventMin: string, numbers: number[], extra: Partial<EventReadResult> = {}): EventReadResult => ({
      fabricId: '1',
      nodeId: '5',
      status: 'complete',
      reason: null,
      eventMin,
      oldestEventNumber: numbers.length ? String(numbers[0]) : null,
      newestEventNumber: numbers.length ? String(numbers[numbers.length - 1]) : null,
      hasMore: false,
      events: numbers.map((n) => lockEvent(n, { source: 'read' })),
      ...extra,
    });

    it('applies the snapshot as changed-while-unobserved, recovers missed events once and records the trigger', async () => {
      const lock = await h.one('endpoints', { nodeRef: await nodeRef(), endpointId: 1 });
      await h.state.ingestReport({
        fabricId: '1',
        nodeId: '5',
        endpointId: 1,
        clusterId: DOOR_LOCK,
        attributeId: 0,
        value: 1,
        observedAt: at(0),
        source: 'subscription_report',
      });
      snapshot = [
        {
          fabricId: '1',
          nodeId: '5',
          health: report(),
          attributes: [{ endpointId: 1, clusterId: DOOR_LOCK, attributeId: 0, value: 2 }],
          truncated: false,
          takenAt: at(5000),
        },
      ];
      reads = (eventMin) => read(eventMin, [41, 42]);
      const status = await reconciliation.request(null, { trigger: 'sidecar_restart' });
      expect(status).toMatchObject({ lastResult: 'applied', lastTrigger: 'sidecar_restart' });
      expect(status.lastSummary?.recovery).toEqual({ snapshotValues: 1, eventsRecovered: 2, gaps: 0, pending: 0 });
      const [entry] = await h.state.read(lock.id);
      // Found changed, not watched changing: no external change, no audit entry for it.
      expect(entry).toMatchObject({
        reported: { value: 2 },
        externalChange: null,
        changedWhileUnobserved: { at: at(5000) },
      });
      expect(h.sidecar.bodies.find((b) => b.operation === 'nodes.events.read')?.body).toMatchObject({ eventMin: '41' });
      expect(recorded().map((e) => [e.action, e.details.observation ?? e.details.trigger])).toEqual([
        ['matter.lock_operated', 'recovered'],
        ['matter.lock_operated', 'recovered'],
        ['matter.reconciliation_run', 'sidecar_restart'],
      ]);
      expect((await healthRow())?.recoverFrom).toBeNull();
      // A second run reads nothing again and audits nothing twice.
      h.audit.mockClear();
      await reconciliation.request(null, { trigger: 'connect' });
      expect(recorded()).toEqual([]);
    });

    it('clears the changed-while-unobserved marker when a live report confirms a later command', async () => {
      const lock = await h.one('endpoints', { nodeRef: await nodeRef(), endpointId: 1 });
      const lockState = (value: number, ms: number, source: DeviceStatePayload['source'] = 'subscription_report') =>
        h.state.ingestReport(
          {
            fabricId: '1',
            nodeId: '5',
            endpointId: 1,
            clusterId: DOOR_LOCK,
            attributeId: 0,
            value,
            observedAt: at(ms),
            source,
          },
          at(ms),
        );
      await lockState(1, 0);
      snapshot = [
        {
          fabricId: '1',
          nodeId: '5',
          health: report(),
          attributes: [{ endpointId: 1, clusterId: DOOR_LOCK, attributeId: 0, value: 2 }],
          truncated: false,
          takenAt: at(5000),
        },
      ];
      reads = (eventMin) => read(eventMin, []);
      await reconciliation.request(null, { trigger: 'connect' });
      expect((await h.state.read(lock.id))[0]).toMatchObject({ changedWhileUnobserved: { at: at(5000) } });
      await h.state.recordRequest(
        {
          endpointRef: lock.id,
          stateKey: 'lockState',
          clusterId: DOOR_LOCK,
          commandId: 0,
          value: 1,
          requestedBy: 7,
          requestId: '00000000-0000-4000-8000-000000000003',
        },
        at(6000),
      );
      await lockState(1, 7000);
      expect((await h.state.read(lock.id))[0]).toMatchObject({ reported: { value: 1 }, changedWhileUnobserved: null });
    });

    it('counts a node whose snapshot was truncated as pending, applying the values it holds', async () => {
      snapshot = [
        {
          fabricId: '1',
          nodeId: '5',
          health: report(),
          attributes: [{ endpointId: 1, clusterId: DOOR_LOCK, attributeId: 0, value: 2 }],
          truncated: true,
          takenAt: at(5000),
        },
      ];
      reads = (eventMin) => read(eventMin, []);
      const status = await reconciliation.request(null, { trigger: 'connect' });
      expect(status.lastSummary?.recovery).toMatchObject({ snapshotValues: 1, pending: 1 });
    });

    it('writes exactly one gap entry for a range the device no longer holds', async () => {
      reads = (eventMin) => read(eventMin, [45, 46], { status: 'truncated' });
      await reconciliation.request(null, { trigger: 'missed_sequence' });
      const gaps = recorded().filter((e) => e.action === 'matter.history_gap');
      expect(gaps).toMatchObject([{ details: { fromEventNumber: '41', toEventNumber: '44', category: 'security' } }]);
      // The same range found again (a crash before the cursor was stored) is not a second gap.
      await events.markUnobserved();
      await h.tables.nodeHealth.update({ nodeRef: await nodeRef() }, { recoverFrom: '41' });
      await reconciliation.request(null, { trigger: 'missed_sequence' });
      expect(recorded().filter((e) => e.action === 'matter.history_gap')).toHaveLength(1);
    });

    it('keeps a node pending when its subscription broke again while its events were read', async () => {
      reads = (eventMin) => read(eventMin, [41]);
      // The subscription is down again by the time the read completes.
      await events.ingestHealth(report({ ...LOST, reason: 'subscription_lost' }), at(6000));
      await reconciliation.request(null, { trigger: 'missed_sequence' });
      // The read got 41; events after it may still be missed while the subscription is down.
      expect((await healthRow())?.recoverFrom).toBe('42');
    });

    it('continues a recovery that needed more pages than one run reads, keeping the gap it found', async () => {
      let calls = 0;
      reads = (eventMin) => {
        calls += 1;
        const n = Number(eventMin) + (calls === 1 ? 4 : 0);
        return read(eventMin, [n], { status: calls === 1 ? 'truncated' : 'complete', hasMore: true });
      };
      const status = await reconciliation.request(null, { trigger: 'missed_sequence' });
      expect(calls).toBe(10);
      expect(status.lastSummary?.recovery).toMatchObject({ gaps: 1, pending: 1 });
      // The next run starts after the last event read, not from the beginning again.
      const row = await healthRow();
      expect(BigInt(row?.recoverFrom ?? '0')).toBeGreaterThan(45n);
      expect(recorded().filter((e) => e.action === 'matter.history_gap')).toMatchObject([
        { details: { fromEventNumber: '41', toEventNumber: '44' } },
      ]);
    });

    it('keeps the event keys of a node with a recovery pending past their retention', async () => {
      const old = new Date(T0 + 3 * 24 * 60 * 60_000);
      await events.markUnobserved();
      expect(await events.pruneLedger(old)).toBe(0);
      expect(await h.tables.dedupKeys.get('event:1:5:40')).not.toBeNull();
      await h.tables.nodeHealth.update({ nodeRef: await nodeRef() }, { recoverFrom: null });
      expect(await events.pruneLedger(old)).toBe(1);
    });

    it('never writes back recovery marks or events from a fabric-count report', async () => {
      await events.markMissed([lockEvent(41)]);
      const count = (value: number): DeviceStatePayload => ({
        fabricId: '1',
        nodeId: '5',
        endpointId: 0,
        clusterId: 0x003e,
        attributeId: 3,
        value,
        observedAt: at(7000),
        source: 'subscription_report',
      });
      await events.ingestCommissionedFabrics(count(2), at(7000));
      expect(await healthRow()).toMatchObject({ recoverFrom: '41', lastEventNumber: '40', commissionedFabrics: 2 });
    });

    it('recovers the events of a node from the lowest one the plugin received but could not apply', async () => {
      await events.markMissed([lockEvent(43), lockEvent(42)]);
      expect(await healthRow()).toMatchObject({ recoverFrom: '42' });
      // Already pending from lower down: unchanged.
      await events.markMissed([lockEvent(50)]);
      expect((await healthRow())?.recoverFrom).toBe('42');
    });

    it('records a fabric mismatch as the trigger of the run that found it', async () => {
      h.sidecar.list = inventory('2', [lockNode()]);
      const status = await reconciliation.request(null, { trigger: 'connect' });
      expect(status.lastTrigger).toBe('fabric_mismatch');
      expect(status.lastSummary?.triggers).toEqual(['connect', 'fabric_mismatch']);
    });

    it('leaves an asleep or unreachable node pending without inventing events', async () => {
      reads = (eventMin) => read(eventMin, [], { status: 'unavailable', reason: 'asleep' });
      const status = await reconciliation.request(null, { trigger: 'sidecar_restart' });
      expect(status.lastSummary?.recovery).toMatchObject({ eventsRecovered: 0, gaps: 0, pending: 1 });
      expect((await healthRow())?.recoverFrom).toBe('41');
      expect(recorded().filter((e) => e.action !== 'matter.reconciliation_run')).toEqual([]);
    });

    it('skips recovery against a sidecar without the subscriptions family', async () => {
      h.sidecar.handlers['nodes.state.list'] = () => {
        throw new Error('must not be called');
      };
      const status = h.sidecar.status();
      jest.spyOn(h.sidecar, 'status').mockReturnValue({
        ...status,
        capabilities: {
          capabilities: [
            { family: 'inventory', defined: true, available: true },
            { family: 'subscriptions', defined: true, available: false },
          ],
        },
      } as never);
      const result = await reconciliation.request(null, { trigger: 'connect' });
      expect(result.lastSummary?.recovery).toEqual({ snapshotValues: 0, eventsRecovered: 0, gaps: 0, pending: 0 });
    });
  });
});
