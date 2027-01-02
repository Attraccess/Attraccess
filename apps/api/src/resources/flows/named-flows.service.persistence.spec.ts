import { GLOBAL_FLOWS, flowsOfResource } from './named-flows.service';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ResourceFlowNodeType } from '@attraccess/application-models';
import {
  openFlowCanvasDatabase,
  startToDeviceCanvas,
  testActor,
} from '../../database/adapters/flows/flow-canvas-database.test-fixture';
import { TypeOrmFlowEditLeaseStore } from '../../database/adapters/flows/typeorm-flow-edit-lease.store';
import { unitOfWorkFor } from '../../database/adapters/shared-unit-of-work';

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

  describe('a canvas rewritten from what was read before', () => {
    const owner = () => flowsOfResource(db.resource.id);
    const moved = (canvas: Awaited<ReturnType<typeof db.graph.loadCanvas>>) => ({
      ...canvas,
      nodes: canvas.nodes.map((node) =>
        node.id === 'r-device' ? { ...node, data: { ...node.data, deviceId: 'new' } } : node,
      ),
    });
    const deviceId = async () => (await db.nodes.findOneByOrFail({ id: 'r-device' })).data.deviceId;
    let read: Awaited<ReturnType<typeof db.graph.loadCanvas>>;
    beforeEach(async () => {
      await saveCanvasOfResourceFlow(db, startToDeviceCanvas('r'), testActor);
      read = await db.graph.loadCanvas(db.resourceFlow.id);
      db.audit.record.mockClear();
    });

    it('is written with its edges, and audited with who did it', async () => {
      await db.namedFlows.rewriteCanvas(owner(), db.resourceFlow.id, read, moved(read), testActor);
      expect(await deviceId()).toBe('new');
      expect(await db.edges.count({ where: { flowId: db.resourceFlow.id } })).toBe(1);
      expect(db.audit.record).toHaveBeenCalledTimes(1);
      expect(db.audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ actor: testActor, subject: expect.objectContaining({ id: db.resource.id }) }),
        expect.anything(),
      );
    });

    it('is not written when the flow changed meanwhile', async () => {
      const edited = startToDeviceCanvas('r');
      edited.nodes[1].data = { ...edited.nodes[1].data, deviceId: 'edited' };
      await saveCanvasOfResourceFlow(db, edited, testActor);
      db.audit.record.mockClear();
      await expect(
        db.namedFlows.rewriteCanvas(owner(), db.resourceFlow.id, read, moved(read), testActor),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(await deviceId()).toBe('edited');
      expect(db.audit.record).not.toHaveBeenCalled();
    });

    it('is not written when the last look inside the transaction refuses, and sees what was committed by then', async () => {
      const leases = new TypeOrmFlowEditLeaseStore(db.source, unitOfWorkFor(db.source));
      const now = new Date();
      await leases.acquire(
        db.resourceFlow.id,
        { userId: 3, username: 'editor' } as never,
        now,
        new Date(+now + 60_000),
      );
      const seen: unknown[] = [];
      const writing = db.namedFlows.rewriteCanvas(
        owner(),
        db.resourceFlow.id,
        read,
        moved(read),
        testActor,
        async (scope) => {
          seen.push(await leases.read(db.resourceFlow.id, now, scope));
          throw new Error('somebody edits the flow');
        },
      );
      await expect(writing).rejects.toThrow('somebody edits the flow');
      expect(seen).toEqual([expect.objectContaining({ holder: expect.objectContaining({ userId: 3 }) })]);
      expect(await deviceId()).toBe('plug');
      expect(db.audit.record).not.toHaveBeenCalled();
    });

    it('is reported as not found when the flow was deleted before or during the write', async () => {
      const replace = db.graph.replaceCanvas.bind(db.graph);
      jest.spyOn(db.graph, 'replaceCanvas').mockImplementationOnce(async (...args) => {
        await db.flows.delete({ id: db.resourceFlow.id });
        return replace(...args);
      });
      const write = () => db.namedFlows.rewriteCanvas(owner(), db.resourceFlow.id, read, moved(read), testActor);
      await expect(write()).rejects.toBeInstanceOf(NotFoundException);
      await expect(write()).rejects.toBeInstanceOf(NotFoundException);
      expect(await db.nodes.count()).toBe(0);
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
