import { GLOBAL_FLOWS, flowsOfResource } from './named-flows.service';
import { BadRequestException } from '@nestjs/common';
import {
  openFlowCanvasDatabase,
  startToDeviceCanvas,
  testActor,
} from '../../database/adapters/flows/flow-canvas-database.test-fixture';

// Several real database setups; coverage runs on loaded CI machines exceed Jest's 5 s default.
const saveCanvasOfResourceFlow = (
  db: Awaited<ReturnType<typeof openFlowCanvasDatabase>>,
  canvas: ReturnType<typeof startToDeviceCanvas>,
  actor: Parameters<typeof db.namedFlows.saveCanvas>[3],
) => db.namedFlows.saveCanvas(flowsOfResource(db.resource.id), db.resourceFlow.id, canvas, actor);

describe('saving a resource flow with ids owned by another flow', () => {
  jest.setTimeout(30_000);
  let db: Awaited<ReturnType<typeof openFlowCanvasDatabase>>;
  beforeEach(async () => {
    db = await openFlowCanvasDatabase();
  });
  afterEach(() => db.source.destroy());

  it('rejects ids of a global flow with 400 naming them and leaves both flows untouched', async () => {
    await db.namedFlows.saveCanvas(GLOBAL_FLOWS, db.flow.id, startToDeviceCanvas('g'), testActor);
    await saveCanvasOfResourceFlow(db, startToDeviceCanvas('r'), testActor);
    db.audit.record.mockClear();

    const saving = saveCanvasOfResourceFlow(
      db,
      {
        nodes: [...startToDeviceCanvas('g').nodes, ...startToDeviceCanvas('r2').nodes],
        edges: startToDeviceCanvas('g').edges,
      },
      testActor,
    );
    await expect(saving).rejects.toBeInstanceOf(BadRequestException);
    await expect(saving).rejects.toMatchObject({
      response: {
        message: expect.arrayContaining([expect.stringContaining('g-start'), expect.stringContaining('g-edge')]),
        nodeIds: expect.arrayContaining(['g-start', 'g-device']),
        edgeIds: ['g-edge'],
      },
    });
    expect(db.audit.record).not.toHaveBeenCalled();

    const owners = async () =>
      (await db.nodes.find({ order: { id: 'ASC' } })).map(({ id, resourceId, flowId }) => ({ id, resourceId, flowId }));
    expect(await owners()).toEqual([
      { id: 'g-device', resourceId: null, flowId: db.flow.id },
      { id: 'g-start', resourceId: null, flowId: db.flow.id },
      // The failed save rolled back: the resource's own flow is still there.
      { id: 'r-device', resourceId: db.resource.id, flowId: db.resourceFlow.id },
      { id: 'r-start', resourceId: db.resource.id, flowId: db.resourceFlow.id },
    ]);
    expect(await db.edges.findOneByOrFail({ id: 'g-edge' })).toMatchObject({ flowId: db.flow.id, resourceId: null });
  });

  it('saves its own ids again', async () => {
    await saveCanvasOfResourceFlow(db, startToDeviceCanvas('r'), testActor);
    await expect(saveCanvasOfResourceFlow(db, startToDeviceCanvas('r'), testActor)).resolves.toMatchObject({
      nodes: [{ id: 'r-start' }, { id: 'r-device' }],
    });
    expect(await db.nodes.count({ where: { resourceId: db.resource.id } })).toBe(2);
  });

  it('returns saved nodes and edges as plain records without the resource relation', async () => {
    const saved = await saveCanvasOfResourceFlow(db, startToDeviceCanvas('r'), testActor);
    expect(saved.nodes[0]).toMatchObject({ id: 'r-start', resourceId: db.resource.id, flowId: db.resourceFlow.id });
    expect(saved.nodes[0]).not.toHaveProperty('resource');
    expect(saved.edges[0]).toMatchObject({ id: 'r-edge', resourceId: db.resource.id, flowId: db.resourceFlow.id });
    expect(saved.edges[0]).not.toHaveProperty('resource');
  });

  it('keeps the previous canvas when persisting the new one fails after the old rows were deleted', async () => {
    await saveCanvasOfResourceFlow(db, startToDeviceCanvas('r'), testActor);
    // The audit row is written after the canvas rows, inside the same unit of work.
    db.audit.record.mockRejectedValueOnce(new Error('database rejected write'));

    await expect(saveCanvasOfResourceFlow(db, { nodes: [], edges: [] }, testActor)).rejects.toThrow(
      'database rejected write',
    );

    expect(await db.nodes.count({ where: { resourceId: db.resource.id } })).toBe(2);
    expect(await db.edges.count({ where: { resourceId: db.resource.id } })).toBe(1);
  });

  it('rejects ids of another flow of the same resource', async () => {
    const owner = flowsOfResource(db.resource.id);
    const second = await db.namedFlows.create(owner, { name: 'Second' }, testActor);
    await saveCanvasOfResourceFlow(db, startToDeviceCanvas('r'), testActor);

    await expect(db.namedFlows.saveCanvas(owner, second.id, startToDeviceCanvas('r'), testActor)).rejects.toMatchObject(
      {
        response: { statusCode: 400, edgeIds: ['r-edge'] },
      },
    );
    expect(await db.nodes.count({ where: { flowId: second.id } })).toBe(0);
    expect(await db.nodes.count({ where: { flowId: db.resourceFlow.id } })).toBe(2);
  });

  it('deletes a flow with its canvas and keeps the other flows', async () => {
    const owner = flowsOfResource(db.resource.id);
    const second = await db.namedFlows.create(owner, { name: 'Second' }, testActor);
    await saveCanvasOfResourceFlow(db, startToDeviceCanvas('r'), testActor);
    await db.namedFlows.saveCanvas(owner, second.id, startToDeviceCanvas('s'), testActor);

    await db.namedFlows.delete(owner, second.id, testActor);

    expect((await db.nodes.find()).map((node) => node.flowId)).toEqual([db.resourceFlow.id, db.resourceFlow.id]);
    expect(await db.edges.count()).toBe(1);
  });
});
