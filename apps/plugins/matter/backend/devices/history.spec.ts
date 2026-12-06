import type { DeviceEventPayload } from '@attraccess/matter-contract';
import { SidecarUnavailableError } from '../client/errors';
import { createMatterHarness, facts, health, node, type MatterHarness } from '../testing/matter-harness.test-utils';
import { MatterDevicesController } from './controller';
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
    h.fake.nodes = [];
    await h.recovery.recover();
    expect(await h.tables.nodeHistory.find()).toEqual([]);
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
