import type { DeviceEventPayload } from '@attraccess/matter-contract';
import { SidecarUnavailableError } from '../client/errors';
import {
  ADMIN,
  createMatterHarness,
  FABRIC_ID,
  facts,
  health,
  node,
  type MatterHarness,
} from '../testing/matter-harness.test-utils';
import { MatterDevicesController } from './controller';
import { HEALTH_AUDIT_WINDOW_MS } from './device-events.service';
import { auditSubjectId, nodeKey } from './subject';

const DOOR_LOCK = 0x0101;

const event = (eventNumber: string, extra: Partial<DeviceEventPayload> = {}): DeviceEventPayload => ({
  fabricId: '4242',
  nodeId: '5',
  endpointId: 1,
  clusterId: DOOR_LOCK,
  eventId: 2,
  eventNumber,
  priority: 'critical',
  deviceTimestamp: null,
  systemTimestampMs: 1_000,
  receivedAt: new Date().toISOString(),
  data: { lockOperationType: 1, operationSource: 3, userIndex: 2 },
  source: 'subscription',
  device: facts({ nodeLabel: 'Front door', productName: 'Lock' }),
  ...extra,
});

describe('history', () => {
  let h: MatterHarness;
  beforeEach(() => {
    h = createMatterHarness();
    h.fake.nodes = [node('5')];
  });
  afterEach(() => h.close());

  const ingest = (payload: DeviceEventPayload) => h.events.ingestEvent(payload, payload.receivedAt);

  it('writes entries that read on their own, with readable labels next to the numbers', async () => {
    await ingest(event('1'));
    const entry = h.last('matter.lock_operated');
    expect(entry?.subject).toEqual({ type: 'matter.node', id: auditSubjectId(nodeKey('4242', '5')) });
    expect(entry?.principal).toEqual({ kind: 'system' });
    expect(entry?.details).toEqual({
      subjectLabel: 'Front door (Acme Lock, node 5)',
      fabricId: '4242',
      nodeId: '5',
      endpointId: 1,
      uniqueId: 'U-5',
      nodeLabel: 'Front door',
      vendorName: 'Acme',
      productName: 'Lock',
      serialNumber: 'SN-5',
      category: 'security',
      origin: 'keypad',
      originLabel: 'keypad',
      observation: 'live',
      eventNumber: '1',
      systemTimestampMs: 1_000,
      receivedAt: expect.any(String),
      lockOperationType: 1,
      lockOperationTypeLabel: 'unlock',
      operationSource: 3,
      operationSourceLabel: 'keypad',
      userIndex: 2,
    });
    expect(Object.keys(entry?.details ?? {}).filter((key) => key.endsWith('Ref'))).toEqual([]);
  });

  it('writes each event once, and a priming event only when it lies in what was observed', async () => {
    await ingest(event('5', { priming: true }));
    expect(h.actions()).toEqual([]);
    await ingest(event('6'));
    await ingest(event('6'));
    await ingest(event('7', { priming: true }));
    expect(h.actions()).toEqual(['matter.lock_operated', 'matter.lock_operated']);
    expect(h.entries()[1].details.observation).toBe('recovered');
  });

  it('audits only the unreachable, faulted and recovered edges, once per window', async () => {
    const report = (state: 'reachable' | 'unreachable' | 'sleeping' | 'unknown') =>
      h.events.ingestHealth(health('5', { state, device: facts() }), new Date().toISOString());
    await report('reachable');
    await report('unreachable');
    // An outage of Matter itself neither hides nor repeats an edge.
    await report('unknown');
    await report('unreachable');
    await report('reachable');
    await report('sleeping');
    await report('unreachable');
    const transitions = h.entries().map((entry) => entry.details.transition);
    expect(transitions).toEqual(['unreachable', 'recovered']);
    expect(h.entries()[1].details).toMatchObject({
      healthState: 'reachable',
      previousHealthState: 'unreachable',
      nodeLabel: 'Plug 5',
    });
  });

  it('audits each of unreachable, faulted and recovered once per window, and again in the next window', async () => {
    // The start of a window, so the whole test stays inside it until the clock is moved on.
    jest.useFakeTimers({ now: Math.ceil(Date.now() / HEALTH_AUDIT_WINDOW_MS) * HEALTH_AUDIT_WINDOW_MS });
    try {
      const report = async (...states: ('reachable' | 'unreachable' | 'faulted')[]) => {
        for (const state of states) {
          await h.events.ingestHealth(health('5', { state, device: facts() }), new Date().toISOString());
          jest.advanceTimersByTime(60_000);
        }
      };
      const transitions = () =>
        h.entries().map((entry) => [entry.details.transition, entry.details.previousHealthState]);
      await report('reachable', 'unreachable', 'reachable', 'faulted', 'reachable');
      await report('unreachable', 'faulted', 'reachable', 'faulted', 'unreachable', 'reachable');
      expect(transitions()).toEqual([
        ['unreachable', 'reachable'],
        ['recovered', 'unreachable'],
        ['faulted', 'reachable'],
      ]);
      expect(h.entries().every((entry) => entry.action === 'matter.node_health_changed')).toBe(true);

      jest.setSystemTime(Math.ceil(Date.now() / HEALTH_AUDIT_WINDOW_MS) * HEALTH_AUDIT_WINDOW_MS);
      await report('unreachable', 'reachable', 'faulted', 'unreachable', 'reachable');
      expect(transitions().slice(3)).toEqual([
        ['unreachable', 'reachable'],
        ['recovered', 'unreachable'],
        ['faulted', 'reachable'],
      ]);
    } finally {
      jest.useRealTimers();
    }
  });

  it('reads what was missed after Matter resumed and records the lost range once', async () => {
    await ingest(event('3'));
    h.fake.handlers['nodes.events.read'] = () => ({
      fabricId: '4242',
      nodeId: '5',
      status: 'truncated',
      reason: null,
      eventMin: '4',
      oldestEventNumber: '8',
      newestEventNumber: '8',
      hasMore: false,
      events: [event('8', { source: 'read' })],
    });
    await h.events.markUnobserved();
    h.storageAttached();
    await h.recovery.recover();
    expect(h.actions()).toEqual(['matter.lock_operated', 'matter.lock_operated', 'matter.history_gap']);
    expect(h.last('matter.history_gap')?.details).toMatchObject({
      fromEventNumber: '4',
      toEventNumber: '7',
      subjectLabel: 'Plug 5 (Acme Plug, node 5)',
    });
    expect(await h.events.pendingRecovery()).toEqual([]);
  });

  it('forgets the bookkeeping of a node that left the fabric', async () => {
    await ingest(event('3'));
    await h.events.markUnobserved();
    const notice = (endpoint: string) => ({
      endpoint,
      warningSent: true,
      criticalSent: false,
      replacementSent: false,
      faultSent: false,
      lastPercent: 15,
      replacedAt: null,
      updatedAt: '2026-12-01T08:00:00.000Z',
    });
    // Node 50 shares the prefix "5" but not the node: its notice stays.
    for (const endpoint of [`${FABRIC_ID}:5:1`, `${FABRIC_ID}:5:2`, `${FABRIC_ID}:50:1`]) {
      await h.tables.batteryNotices.upsert(notice(endpoint), { conflictOn: ['endpoint'], update: ['lastPercent'] });
    }
    h.fake.nodes = [];
    await h.recovery.recover();
    expect(await h.tables.nodeHistory.find()).toEqual([]);
    expect((await h.tables.batteryNotices.find()).map((row) => row.endpoint)).toEqual([`${FABRIC_ID}:50:1`]);
  });

  it('records a lock that moved without Attraccess, from live values only', async () => {
    const state = (value: number, priming?: true) =>
      h.fake.emit('device.state', {
        fabricId: '4242',
        nodeId: '5',
        endpointId: 1,
        clusterId: DOOR_LOCK,
        attributeId: 0,
        value,
        observedAt: new Date().toISOString(),
        source: 'subscription_report',
        device: facts(),
        ...(priming ? { priming } : {}),
      });
    state(1, true);
    state(2);
    await h.ingestion.idle();
    expect(h.last('matter.lock_state_changed')?.details).toMatchObject({
      lockState: 2,
      lockStateLabel: 'unlocked',
      previousLockState: 1,
      previousLockStateLabel: 'locked',
    });
  });

  it('keeps the history of a lock after the lock left the fabric', async () => {
    const state = (value: number) =>
      h.fake.emit('device.state', {
        fabricId: '4242',
        nodeId: '5',
        endpointId: 1,
        clusterId: DOOR_LOCK,
        attributeId: 0,
        value,
        observedAt: new Date().toISOString(),
        source: 'subscription_report',
        device: facts(),
      });
    state(1);
    state(2);
    await h.ingestion.idle();
    await h.removal.remove('5', { mode: 'force', confirm: true }, ADMIN);
    expect((await h.reads.list()).nodes).toEqual([]);
    const page = await h.history.page('4242', '5');
    if (page.status !== 'ok') throw new Error('The history must be readable.');
    expect(page.items.map((item) => item.action)).toEqual(
      expect.arrayContaining(['matter.lock_state_changed', 'matter.node_force_removed_from_fabric']),
    );
  });

  it('records a change of the number of administrators', async () => {
    const count = (value: number) =>
      h.events.ingestCommissionedFabrics(
        {
          fabricId: '4242',
          nodeId: '5',
          endpointId: 0,
          clusterId: 0x003e,
          attributeId: 3,
          value,
          observedAt: new Date().toISOString(),
          source: 'subscription_report',
        },
        new Date().toISOString(),
      );
    await count(1);
    await count(2);
    await count(2);
    expect(h.actions()).toEqual(['matter.administrators_changed']);
    expect(h.entries()[0].details).toMatchObject({ change: 'fabric_added', commissionedFabrics: 2 });
  });

  describe('of a device', () => {
    let controller: MatterDevicesController;
    beforeEach(() => {
      controller = new MatterDevicesController(h.reads, h.state, h.history, h.labels);
    });

    it('stays readable by node number after the device left, from the audit log alone', async () => {
      await ingest(event('1'));
      await h.removal.remove('5', { mode: 'normal', confirm: true }, { userId: 7, authenticationMethod: 'session' });
      expect((await h.reads.list()).nodes).toEqual([]);
      const page = await controller.nodeHistory('5', {});
      expect(page.items.map((item) => item.action)).toEqual([
        'matter.node_removed_from_fabric',
        'matter.lock_operated',
      ]);
      expect(page.items[0].details).toMatchObject({ nodeLabel: 'Plug 5', serialNumber: 'SN-5' });
    });

    it('is found without the sidecar through the fabric the audit log recorded', async () => {
      h.fake.fabricId = null;
      await h.fabric.create(undefined, { userId: 7, authenticationMethod: 'session' });
      await ingest(event('1'));
      h.fake.setState('degraded');
      const page = await controller.nodeHistory('5', {});
      expect(page.items).toHaveLength(1);
      expect((await controller.nodeHistory('5', { fabricId: '1' })).items).toEqual([]);
    });

    it('answers 503 rather than an empty history when the audit log cannot be read', async () => {
      h.audit.query.mockResolvedValue({ status: 'unavailable' } as never);
      await expect(controller.nodeHistory('5', {})).rejects.toMatchObject({ status: 503 });
    });

    it('holds a name change written while the sidecar could not tell the fabric', async () => {
      h.fake.fabricId = null;
      await h.fabric.create(undefined, { userId: 7, authenticationMethod: 'session' });
      h.fake.handlers['fabric.get'] = () => {
        throw new SidecarUnavailableError('gone');
      };
      await h.labels.write('5', { endpointId: 0, label: 'Door' }, { userId: 7, authenticationMethod: 'session' });
      expect(h.last('matter.node_label_changed')).toMatchObject({
        subject: { type: 'matter.node', id: auditSubjectId(nodeKey('4242', '5')) },
        details: { fabricId: '4242', nodeId: '5', nodeLabel: 'Door', previousNodeLabel: 'Plug 5' },
      });
      const page = await controller.nodeHistory('5', {});
      expect(page.items.map((item) => item.action)).toEqual(['matter.node_label_changed']);
    });
  });

  describe('of a door lock', () => {
    const inventoryReads = () => h.fake.sent('inventory.get').length;

    it('reads the own fabric index once per node, and never for a duplicate or priming event', async () => {
      await ingest(event('1', { data: { lockOperationType: 1, operationSource: 7, fabricIndex: 1 } }));
      expect(inventoryReads()).toBe(1);
      await ingest(event('1'));
      await ingest(event('0', { priming: true }));
      await ingest(event('2', { data: { lockOperationType: 0, operationSource: 7, fabricIndex: 1 } }));
      expect(inventoryReads()).toBe(1);
      // A remote operation on Attraccess's own fabric (index 1, kept from the first read) is never another fabric's.
      expect(h.entries().map((entry) => entry.details.origin)).toEqual(['unknown', 'unknown']);
      expect(h.actions()).toEqual(['matter.lock_operated', 'matter.lock_operated']);
    });

    it('reads the index again after a failed read, and after the node left', async () => {
      h.fake.handlers['inventory.get'] = () => {
        throw new SidecarUnavailableError('gone');
      };
      await ingest(event('1'));
      delete h.fake.handlers['inventory.get'];
      await ingest(event('2'));
      expect(inventoryReads()).toBe(2);
      await ingest(event('3'));
      expect(inventoryReads()).toBe(2);
      await h.events.forget('4242', '5');
      await ingest(event('4'));
      expect(inventoryReads()).toBe(3);
    });
  });

  it('writes the bookkeeping row only when a health report changes what it keeps', async () => {
    const upserts = jest.spyOn(h.tables.nodeHistory, 'upsert');
    const report = (state: 'reachable' | 'unreachable', extra = {}) =>
      h.events.ingestHealth(health('5', { state, ...extra }), new Date().toISOString());
    await report('reachable');
    expect(upserts).toHaveBeenCalledTimes(1);
    await report('reachable');
    await report('reachable', { lastReportAt: new Date(Date.now() + 1_000).toISOString() });
    expect(upserts).toHaveBeenCalledTimes(1);
    await report('unreachable');
    expect(upserts).toHaveBeenCalledTimes(2);
    expect(h.actions()).toEqual(['matter.node_health_changed']);
    expect((await h.tables.nodeHistory.get(nodeKey('4242', '5')))?.knownHealthState).toBe('unreachable');
  });

  it('asks for the facts live and records ids only when the sidecar is gone', async () => {
    h.fake.handlers['inventory.get'] = () => {
      throw new SidecarUnavailableError('gone');
    };
    expect(await h.reads.subject('5')).toEqual({
      type: 'matter.node',
      fabricId: '4242',
      nodeId: '5',
      device: null,
    });
  });
});
