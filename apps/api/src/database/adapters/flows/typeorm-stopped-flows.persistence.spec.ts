import { ResourceFlowNodeType, type StoppedFlowRecord } from '@attraccess/application-models';
import { Flow, ResourceFlowNode } from '@attraccess/database-entities';
import { flowsOfResource, GLOBAL_FLOWS } from '../../../resources/flows/named-flows.service';
import { openFlowCanvasDatabase, startToDeviceCanvas, testActor } from './flow-canvas-database.test-fixture';
import { TypeOrmFlowTriggerStore } from './typeorm-flow-trigger.store';
import { TypeOrmFlowEditLeaseStore } from './typeorm-flow-edit-lease.store';

const stopped: StoppedFlowRecord = {
  stoppedAt: '2026-12-01T10:00:00.000Z',
  canvas: 'v1.encrypted',
  problems: [
    { nodeId: 'a', nodeName: null, nodeType: 'x', field: null, expression: null, code: 'old_node_type', details: {} },
  ],
  receivers: [{ nodeId: 'in', name: ' Power off ' }],
  deviceNodes: [],
};
const summary = { stoppedAt: stopped.stoppedAt, problemCount: 1 };

describe('stopped flows (PostgreSQL)', () => {
  jest.setTimeout(30_000);
  let db: Awaited<ReturnType<typeof openFlowCanvasDatabase>>;
  let triggers: TypeOrmFlowTriggerStore;

  beforeEach(async () => {
    db = await openFlowCanvasDatabase();
    triggers = new TypeOrmFlowTriggerStore(db.source, new TypeOrmFlowEditLeaseStore(db.source));
    await db.flows.update({ id: db.resourceFlow.id }, { stopped });
  });
  afterEach(() => db.source.destroy());

  it('are listed and read with a summary, never with their canvas', async () => {
    const owner = flowsOfResource(db.resource.id);
    expect((await db.graph.listFlows(owner))[0]).toMatchObject({ stopped: summary, nodeCount: 0, enabled: true });
    expect((await db.graph.findFlow(db.resourceFlow.id, owner))?.stopped).toEqual(summary);
    expect((await db.graph.listFlows(GLOBAL_FLOWS))[0].stopped).toBeNull();
    expect(await db.graph.findStopped(db.resourceFlow.id)).toEqual(stopped);
    expect(await db.graph.findStopped(db.flow.id)).toBeNull();
    expect(await db.graph.findStopped(999)).toBeNull();
  });

  it('load without their canvas wherever a flow is loaded', async () => {
    const flow = await db.flows.findOneByOrFail({ id: db.resourceFlow.id });
    expect(flow.stopped).toBeUndefined();
    expect({ ...flow.stoppedInfo, canvas: stopped.canvas }).toEqual(stopped);
    expect(flow.stoppedInfo).not.toHaveProperty('canvas');
    expect((await db.flows.findOneByOrFail({ id: db.flow.id })).stoppedInfo).toBeNull();

    await db.graph.replaceCanvas(db.flow.id, startToDeviceCanvas('g'), () => undefined);
    const node = await db.source
      .getRepository(ResourceFlowNode)
      .findOneOrFail({ where: { id: 'g-start' }, relations: { flow: true } });
    expect(node.flow).toBeInstanceOf(Flow);
    expect(node.flow?.stopped).toBeUndefined();

    // Saving a flow that was loaded like this leaves the canvas alone.
    await db.flows.save({ ...flow, name: 'Renamed' });
    expect(await db.graph.findStopped(db.resourceFlow.id)).toEqual(stopped);
  });

  it('keep their name, switch and repair when only these change', async () => {
    const owner = flowsOfResource(db.resource.id);
    await db.namedFlows.update(owner, db.resourceFlow.id, { name: 'Renamed', enabled: false }, testActor);
    expect((await db.graph.findFlow(db.resourceFlow.id, owner))?.stopped).toEqual(summary);
    expect(await db.graph.findStopped(db.resourceFlow.id)).toEqual(stopped);
  });

  it('can run again once a canvas is saved; another flow stays stopped', async () => {
    await db.flows.update({ id: db.flow.id }, { stopped });
    const saved = await db.graph.replaceCanvas(db.resourceFlow.id, startToDeviceCanvas('r'), () => undefined);
    expect(saved?.saved.nodes).toHaveLength(2);
    expect(await db.graph.findStopped(db.resourceFlow.id)).toBeNull();
    expect(await db.graph.findStopped(db.flow.id)).toEqual(stopped);
  });

  describe('in the audit log', () => {
    const owner = () => flowsOfResource(db.resource.id);
    const old = {
      nodes: [
        {
          id: 'h',
          type: 'output.http.sendRequest',
          position: { x: 0, y: 0 },
          data: { url: 'http://me:geheim@host/x', headers: { 'X-Key': 'geheim' } },
        },
      ],
      edges: [],
    };
    beforeEach(() =>
      db.flows.update(
        { id: db.resourceFlow.id },
        { stopped: { ...stopped, canvas: db.encryption.encrypt(JSON.stringify(old)) } },
      ),
    );
    const recorded = () => {
      expect(db.audit.record).toHaveBeenCalledTimes(1);
      const event = db.audit.record.mock.calls[0][0];
      expect(JSON.stringify(event)).not.toContain('geheim');
      return event;
    };

    it('keep what they held when a repair replaces it', async () => {
      const canvas = { ...startToDeviceCanvas('r'), repairsStoppedFlow: true };
      await db.namedFlows.saveCanvas(owner(), db.resourceFlow.id, canvas, testActor);
      expect(recorded()).toMatchObject({
        action: 'resource_flow.updated',
        details: { removedNodeCount: 1, 'before.nodeCount': 1, 'after.nodeCount': 2 },
      });
      expect(JSON.stringify(recorded())).toContain('output.http.sendRequest');
    });

    it('keep what they held when they are deleted', async () => {
      await db.namedFlows.delete(owner(), db.resourceFlow.id, testActor);
      const event = recorded();
      expect(event).toMatchObject({ action: 'resource_flow.deleted' });
      expect(JSON.stringify(event)).toContain('output.http.sendRequest');
    });
  });

  it('stay stopped when the canvas cannot be saved', async () => {
    await db.graph.replaceCanvas(db.flow.id, startToDeviceCanvas('g'), () => undefined);
    await expect(db.graph.replaceCanvas(db.resourceFlow.id, startToDeviceCanvas('g'), () => undefined)).rejects.toThrow(
      'already used',
    );
    expect(await db.graph.findStopped(db.resourceFlow.id)).toEqual(stopped);
  });

  it('are still known as receivers of links, so a sender can say what is wrong', async () => {
    const location = {
      nodeId: 'in',
      nodeType: ResourceFlowNodeType.LINK_IN,
      receiverName: 'Power off',
      flow: expect.objectContaining({ id: db.resourceFlow.id, stopped: summary }),
      resourceName: 'Laser',
    };
    const flowId = db.resourceFlow.id;
    expect(await db.graph.listLinkReceivers({ resourceId: db.resource.id, global: true })).toEqual([location]);
    expect(await db.graph.listLinkReceivers({ global: true })).toEqual([]);
    expect(
      await db.graph.locateNodes([
        { flowId, nodeId: 'in' },
        { flowId, nodeId: 'other' },
      ]),
    ).toEqual([location]);

    expect(await triggers.findStoppedReceivers({ flowId, nodeId: 'in' })).toEqual(['Main flow']);
    expect(await triggers.findStoppedReceivers({ flowId, nodeId: 'other' })).toEqual([]);
    const { id: resourceId } = db.resource;
    expect(await triggers.findStoppedReceivers({ resourceId, name: 'Power off' })).toEqual(['Main flow']);
    expect(await triggers.findStoppedReceivers({ resourceId, name: 'Other' })).toEqual([]);
    expect(await triggers.findStoppedReceivers({ resourceId: resourceId + 1, name: 'Power off' })).toEqual([]);
    expect(
      (await db.namedFlows.listLinkReceivers(GLOBAL_FLOWS, db.flow.id, async () => true)).map(
        ({ name, flowStopped }) => ({ name, flowStopped }),
      ),
    ).toEqual([{ name: 'Power off', flowStopped: true }]);
  });
});
