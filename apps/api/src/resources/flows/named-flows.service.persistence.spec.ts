import { GLOBAL_FLOWS, flowsOfResource } from './named-flows.service';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ResourceFlowNodeType } from '@attraccess/application-models';
import {
  openFlowCanvasDatabase,
  startToDeviceCanvas,
  testActor,
} from '../../database/adapters/flows/flow-canvas-database.test-fixture';

const T = ResourceFlowNodeType;

// Several real database setups; coverage runs on loaded CI machines exceed Jest's 5 s default.
const saveCanvasOfResourceFlow = (
  db: Awaited<ReturnType<typeof openFlowCanvasDatabase>>,
  canvas: ReturnType<typeof startToDeviceCanvas>,
  actor: Parameters<typeof db.namedFlows.saveCanvas>[3],
) => db.namedFlows.saveCanvas(flowsOfResource(db.resource.id), db.resourceFlow.id, canvas, actor);

describe('NamedFlowsService with a database', () => {
  jest.setTimeout(30_000);
  let db: Awaited<ReturnType<typeof openFlowCanvasDatabase>>;
  beforeEach(async () => {
    db = await openFlowCanvasDatabase();
  });
  afterEach(() => db.source.destroy());

  const owners = async () =>
    (await db.nodes.find({ order: { id: 'ASC' } })).map(({ id, resourceId, flowId }) => ({ id, resourceId, flowId }));

  it('rejects ids of a resource flow with 400 naming them and leaves both flows untouched', async () => {
    await saveCanvasOfResourceFlow(db, startToDeviceCanvas('r'), testActor);
    await db.namedFlows.saveCanvas(GLOBAL_FLOWS, db.flow.id, startToDeviceCanvas('g'), testActor);
    db.audit.record.mockClear();

    const saving = db.namedFlows.saveCanvas(GLOBAL_FLOWS, db.flow.id, startToDeviceCanvas('r'), testActor);
    await expect(saving).rejects.toBeInstanceOf(BadRequestException);
    expect(db.audit.record).not.toHaveBeenCalled();
    await expect(saving).rejects.toMatchObject({
      response: { nodeIds: expect.arrayContaining(['r-start', 'r-device']), edgeIds: ['r-edge'] },
    });
    expect(await owners()).toEqual([
      // The failed save rolled back: the global flow keeps its nodes.
      { id: 'g-device', resourceId: null, flowId: db.flow.id },
      { id: 'g-start', resourceId: null, flowId: db.flow.id },
      { id: 'r-device', resourceId: db.resource.id, flowId: db.resourceFlow.id },
      { id: 'r-start', resourceId: db.resource.id, flowId: db.resourceFlow.id },
    ]);
    expect(await db.edges.findOneByOrFail({ id: 'r-edge' })).toMatchObject({
      resourceId: db.resource.id,
      flowId: db.resourceFlow.id,
    });
  });

  it('rejects ids of another global flow and saves its own ids again', async () => {
    const other = await db.flows.save(db.flows.create({ name: 'Other', enabled: true, scope: 'global' }));
    await db.namedFlows.saveCanvas(GLOBAL_FLOWS, other.id, startToDeviceCanvas('o'), testActor);
    await expect(
      db.namedFlows.saveCanvas(GLOBAL_FLOWS, db.flow.id, startToDeviceCanvas('o'), testActor),
    ).rejects.toMatchObject({
      response: { edgeIds: ['o-edge'] },
    });
    expect(await db.nodes.count({ where: { flowId: other.id } })).toBe(2);

    await db.namedFlows.saveCanvas(GLOBAL_FLOWS, db.flow.id, startToDeviceCanvas('g'), testActor);
    await expect(
      db.namedFlows.saveCanvas(GLOBAL_FLOWS, db.flow.id, startToDeviceCanvas('g'), testActor),
    ).resolves.toMatchObject({
      nodes: [{ id: 'g-start' }, { id: 'g-device' }],
    });
  });

  it('requires a flow for every node and edge, and an owner that matches the scope', async () => {
    const base = { type: T.INPUT_RESOURCE_USAGE_STARTED, position: { x: 0, y: 0 }, data: {} };
    await expect(db.nodes.insert({ ...base, id: 'none', resourceId: db.resource.id })).rejects.toThrow(/null value/);
    await expect(db.edges.insert({ id: 'none', source: 'a', target: 'b' })).rejects.toThrow(/null value/);
    await expect(db.flows.insert({ name: 'No owner', scope: 'resource' })).rejects.toThrow(/CHK_flow_owner/);
    await expect(db.flows.insert({ name: 'Owned', scope: 'global', resourceId: db.resource.id })).rejects.toThrow(
      /CHK_flow_owner/,
    );
  });

  it('does not list, count or open flows of another scope', async () => {
    await db.namedFlows.saveCanvas(GLOBAL_FLOWS, db.flow.id, startToDeviceCanvas('g'), testActor);
    const foreign = db.resourceFlow;

    await expect(db.namedFlows.list(GLOBAL_FLOWS)).resolves.toEqual([
      expect.objectContaining({ id: db.flow.id, nodeCount: 2, scope: 'global' }),
    ]);
    await expect(db.namedFlows.get(GLOBAL_FLOWS, foreign.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(db.namedFlows.getCanvas(GLOBAL_FLOWS, foreign.id)).rejects.toBeInstanceOf(NotFoundException);
    db.audit.record.mockClear();
    await expect(db.namedFlows.update(GLOBAL_FLOWS, foreign.id, { enabled: false }, testActor)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(db.namedFlows.delete(GLOBAL_FLOWS, foreign.id, testActor)).rejects.toBeInstanceOf(NotFoundException);
    // And the other way round: a global flow is not one of the resource's.
    await expect(db.namedFlows.get(flowsOfResource(db.resource.id), db.flow.id)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(db.audit.record).not.toHaveBeenCalled();
  });
});
