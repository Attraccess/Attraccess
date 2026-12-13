import { GLOBAL_FLOWS, flowsOfResource } from './named-flows.service';
import { ResourceFlowNodeType } from '@attraccess/application-models';
import { auditActorOf } from '../../audit/recorder/audit-event';
import { projectAuditRow } from '../../audit/recorder/audit-row';
import { unitOfWorkFor } from '../../database/adapters/shared-unit-of-work';
import {
  openFlowCanvasDatabase,
  startToDeviceCanvas,
  testActor,
} from '../../database/adapters/flows/flow-canvas-database.test-fixture';

const T = ResourceFlowNodeType;

/** The flow services against a real database; the audit recorder is a stand-in whose events are projected. */
const saveCanvasOfResourceFlow = (
  db: Awaited<ReturnType<typeof openFlowCanvasDatabase>>,
  canvas: ReturnType<typeof startToDeviceCanvas>,
  actor: Parameters<typeof db.namedFlows.saveCanvas>[3],
) => db.namedFlows.saveCanvas(flowsOfResource(db.resource.id), db.resourceFlow.id, canvas, actor);

describe('flow audit events', () => {
  let db: Awaited<ReturnType<typeof openFlowCanvasDatabase>>;
  beforeEach(async () => {
    db = await openFlowCanvasDatabase();
  });
  afterEach(() => db.source.destroy());

  const events = () => db.audit.record.mock.calls.map(([event]) => event);
  /** Whether the next recorded event is written while the caller's transaction is still open. */
  const recordsInTransaction = () => {
    const state = { active: false };
    db.audit.record.mockImplementationOnce(async (_event, scope) => {
      state.active = unitOfWorkFor(db.source).handleOf(scope).queryRunner?.isTransactionActive === true;
      return { status: 'recorded' };
    });
    return state;
  };
  const lastEvent = () => {
    const event = events().at(-1);
    if (!event) throw new Error('no audit event was recorded');
    return event;
  };

  describe('resource flow canvas save', () => {
    const tokenActor = auditActorOf({ id: 3, authenticationMethod: 'api-token', apiTokenId: 12 });

    it('records an added canvas with actor, resource subject, counts and an empty before snapshot', async () => {
      await saveCanvasOfResourceFlow(db, startToDeviceCanvas('r'), tokenActor);

      expect(events()).toHaveLength(1);
      expect(lastEvent()).toMatchObject({
        domain: 'resource',
        action: 'resource_flow.updated',
        actor: { id: 3, authenticationMethod: 'api-token', apiTokenId: 12 },
        subject: { type: 'resource', id: db.resource.id },
        details: {
          flowId: db.resourceFlow.id,
          flowName: 'Main flow',
          'before.nodeCount': 0,
          'after.nodeCount': 2,
          'before.edgeCount': 0,
          'after.edgeCount': 1,
          addedNodes: JSON.stringify([
            { id: 'r-start', type: T.INPUT_RESOURCE_USAGE_STARTED },
            { id: 'r-device', type: T.OUTPUT_DEVICE_CONTROL },
          ]),
          addedEdges: '["r-edge"]',
          removedNodes: '[]',
          snapshotDetail: 'full',
        },
      });
      expect(projectAuditRow(lastEvent())).not.toBeNull();
    });

    it('records emptying a canvas with a snapshot that can rebuild it, without secrets', async () => {
      const canvas = startToDeviceCanvas('r');
      canvas.nodes[1].data = { ...canvas.nodes[1].data, arg_password: 'hush' };
      await saveCanvasOfResourceFlow(db, canvas, testActor);
      db.audit.record.mockClear();

      await saveCanvasOfResourceFlow(db, { nodes: [], edges: [] }, testActor);

      const { details } = lastEvent();
      expect(details).toMatchObject({ 'before.nodeCount': 2, 'after.nodeCount': 0, removedEdges: '["r-edge"]' });
      const snapshot = JSON.parse(details['before.snapshot'] as string);
      expect(snapshot.nodes.map((n: { id: string; type: string }) => [n.id, n.type])).toEqual(
        expect.arrayContaining([
          ['r-start', T.INPUT_RESOURCE_USAGE_STARTED],
          ['r-device', T.OUTPUT_DEVICE_CONTROL],
        ]),
      );
      expect(snapshot.nodes.find((n: { id: string }) => n.id === 'r-device').data).toEqual({
        provider: 'fake',
        deviceId: 'plug',
        parts: ['main'],
        action: 'on',
        arg_password: '[redacted]',
      });
      expect(snapshot.edges).toEqual([
        { id: 'r-edge', source: 'r-start', sourceHandle: 'output', target: 'r-device', targetHandle: 'input' },
      ]);
      expect(JSON.stringify(details)).not.toContain('hush');
      expect(projectAuditRow(lastEvent())).not.toBeNull();
    });

    it('records nothing for an unchanged canvas, also when only positions changed', async () => {
      await saveCanvasOfResourceFlow(db, startToDeviceCanvas('r'), testActor);
      db.audit.record.mockClear();

      const moved = startToDeviceCanvas('r');
      moved.nodes.forEach((node, index) => (node.position = { x: 100 * index, y: 50 }));
      await saveCanvasOfResourceFlow(db, moved, testActor);
      expect(db.audit.record).not.toHaveBeenCalled();
    });

    it('records a changed node by id and type', async () => {
      await saveCanvasOfResourceFlow(db, startToDeviceCanvas('r'), testActor);
      const edited = startToDeviceCanvas('r');
      edited.nodes[1].data = { ...edited.nodes[1].data, action: 'toggle' };
      await saveCanvasOfResourceFlow(db, edited, testActor);

      expect(lastEvent().details).toMatchObject({
        changedNodes: JSON.stringify([{ id: 'r-device', type: T.OUTPUT_DEVICE_CONTROL }]),
        addedNodes: '[]',
        removedNodes: '[]',
      });
    });

    it('writes the audit row through the save transaction, so a failing audit rolls the save back', async () => {
      const inTransaction = recordsInTransaction();
      await saveCanvasOfResourceFlow(db, startToDeviceCanvas('r'), testActor);
      expect(inTransaction.active).toBe(true);

      db.audit.record.mockRejectedValueOnce(new Error('audit transaction aborted'));
      await expect(saveCanvasOfResourceFlow(db, { nodes: [], edges: [] }, testActor)).rejects.toThrow(
        'audit transaction aborted',
      );
      expect(await db.nodes.count({ where: { resourceId: db.resource.id } })).toBe(2);
    });
  });

  describe('resource flows', () => {
    const owner = () => flowsOfResource(db.resource.id);
    const subject = () => ({ type: 'resource', id: db.resource.id });

    it('records create, a changed switch and delete with the resource as subject and the flow in the details', async () => {
      const flow = await db.namedFlows.create(owner(), { name: 'Power' }, testActor);
      expect(lastEvent()).toMatchObject({
        action: 'resource_flow.created',
        subject: subject(),
        details: { flowId: flow.id, 'after.name': 'Power', 'after.enabled': 1 },
      });
      expect(projectAuditRow(lastEvent())).not.toBeNull();

      await db.namedFlows.update(owner(), flow.id, { enabled: false }, testActor);
      expect(lastEvent()).toMatchObject({
        action: 'resource_flow.details_updated',
        subject: subject(),
        details: {
          flowId: flow.id,
          flowName: 'Power',
          'before.enabled': 1,
          'after.enabled': 0,
          changedFields: '["enabled"]',
        },
      });
      expect(projectAuditRow(lastEvent())).not.toBeNull();

      await db.namedFlows.delete(owner(), flow.id, testActor);
      expect(lastEvent()).toMatchObject({
        action: 'resource_flow.deleted',
        subject: subject(),
        details: { flowId: flow.id, 'before.name': 'Power', 'before.nodeCount': 0 },
      });
      expect(projectAuditRow(lastEvent())).not.toBeNull();
    });
  });

  describe('global flows', () => {
    const subject = (id: number) => ({ type: 'flow', id });

    it('records a created flow', async () => {
      const flow = await db.namedFlows.create(GLOBAL_FLOWS, { name: ' Door bell ', description: 'rings' }, testActor);
      expect(lastEvent()).toMatchObject({
        domain: 'resource',
        action: 'flow.created',
        actor: testActor,
        subject: subject(flow.id),
        details: { 'after.name': 'Door bell', 'after.enabled': 1, 'after.description': 'rings' },
      });
      expect(projectAuditRow(lastEvent())).not.toBeNull();
    });

    it('records only the changed fields of an update, and nothing when nothing changed', async () => {
      await db.namedFlows.update(GLOBAL_FLOWS, db.flow.id, { name: 'Notify', enabled: true }, testActor);
      expect(db.audit.record).not.toHaveBeenCalled();

      await db.namedFlows.update(GLOBAL_FLOWS, db.flow.id, { name: 'Alarm', enabled: false }, testActor);
      expect(lastEvent()).toMatchObject({
        action: 'flow.updated',
        subject: subject(db.flow.id),
        details: {
          flowName: 'Alarm',
          'before.name': 'Notify',
          'after.name': 'Alarm',
          'before.enabled': 1,
          'after.enabled': 0,
          changedFields: '["name","enabled"]',
        },
      });
      expect(lastEvent().details).not.toHaveProperty('before.description');
      expect(projectAuditRow(lastEvent())).not.toBeNull();
    });

    it('names the flow when only its switch or description changed, so the log can label the subject', async () => {
      await db.namedFlows.update(GLOBAL_FLOWS, db.flow.id, { enabled: false }, testActor);
      expect(lastEvent().details).toMatchObject({ flowName: 'Notify', changedFields: '["enabled"]' });

      await db.namedFlows.update(GLOBAL_FLOWS, db.flow.id, { description: 'rings twice' }, testActor);
      expect(lastEvent().details).toMatchObject({ flowName: 'Notify', changedFields: '["description"]' });
      expect(projectAuditRow(lastEvent())).not.toBeNull();
    });

    it('bounds long names and descriptions of an update', async () => {
      await db.namedFlows.update(
        GLOBAL_FLOWS,
        db.flow.id,
        { name: '🙂'.repeat(3000), description: 'd'.repeat(9000) },
        testActor,
      );
      expect(Buffer.byteLength(JSON.stringify(lastEvent().details), 'utf8')).toBeLessThanOrEqual(4096);
      expect(projectAuditRow(lastEvent())).not.toBeNull();
    });

    it('records a canvas save with the flow name, and nothing for a no-op save', async () => {
      await db.namedFlows.saveCanvas(GLOBAL_FLOWS, db.flow.id, startToDeviceCanvas('g'), testActor);
      expect(lastEvent()).toMatchObject({
        action: 'flow.canvas_updated',
        subject: subject(db.flow.id),
        details: { flowName: 'Notify', 'after.nodeCount': 2, snapshotDetail: 'full' },
      });
      expect(projectAuditRow(lastEvent())).not.toBeNull();

      db.audit.record.mockClear();
      await db.namedFlows.saveCanvas(GLOBAL_FLOWS, db.flow.id, startToDeviceCanvas('g'), testActor);
      expect(db.audit.record).not.toHaveBeenCalled();
    });

    it('records a delete with the canvas as it was before the cascade', async () => {
      await db.namedFlows.saveCanvas(GLOBAL_FLOWS, db.flow.id, startToDeviceCanvas('g'), testActor);
      db.audit.record.mockClear();

      await db.namedFlows.delete(GLOBAL_FLOWS, db.flow.id, testActor);

      expect(await db.nodes.count({ where: { flowId: db.flow.id } })).toBe(0);
      expect(lastEvent()).toMatchObject({
        action: 'flow.deleted',
        subject: subject(db.flow.id),
        details: { 'before.name': 'Notify', 'before.enabled': 1, 'before.nodeCount': 2, 'before.edgeCount': 1 },
      });
      const snapshot = JSON.parse(lastEvent().details['before.snapshot'] as string);
      expect(snapshot.nodes.map((n: { id: string }) => n.id).sort()).toEqual(['g-device', 'g-start']);
      expect(projectAuditRow(lastEvent())).not.toBeNull();
    });

    it('records a canvas save inside its transaction', async () => {
      const inTransaction = recordsInTransaction();
      await db.namedFlows.saveCanvas(GLOBAL_FLOWS, db.flow.id, startToDeviceCanvas('g'), testActor);
      expect(inTransaction.active).toBe(true);
    });
  });
});
