import { Flow, Resource, ResourceFlowEdge, ResourceFlowNode, ResourceUsage, User } from '@attraccess/database-entities';
import { ResourceFlowNodeType, ResourceType, ResourceUsageAction } from '@attraccess/application-models';
import { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { TypeOrmFlowTriggerStore } from './typeorm-flow-trigger.store';
import { TypeOrmFlowEditLeaseStore } from './typeorm-flow-edit-lease.store';
import { legacyEngineTransactionScope } from '../common/legacy-engine-transaction';

// The trigger lookups run against a real PostgreSQL schema, so "disabled flows never run" is not only checked on fakes.
describe('TypeOrmFlowTriggerStore (PostgreSQL)', () => {
  const type = ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED;
  let source: DataSource;
  let store: TypeOrmFlowTriggerStore;
  let laserId: number;
  let drillId: number;
  let enabledFlowId: number;
  let disabledFlowId: number;
  let laserFlowId: number;
  let laserSecondFlowId: number;
  let laserOffFlowId: number;
  let drillFlowId: number;

  const ids = (nodes: Array<{ id: string }>) => nodes.map((node) => node.id).sort();

  beforeAll(async () => {
    source = await createTestDataSource();
    store = new TypeOrmFlowTriggerStore(source, new TypeOrmFlowEditLeaseStore(source));
    const nodes = source.getRepository(ResourceFlowNode);
    const resources = source.getRepository(Resource);
    const flows = source.getRepository(Flow);

    const [laser, drill] = await resources.save([
      resources.create({ name: 'Laser', type: ResourceType.Machine, metadata: { zone: 'A' } }),
      resources.create({ name: 'Drill', type: ResourceType.Machine }),
    ]);
    laserId = laser.id;
    drillId = drill.id;
    const named = (name: string, resourceId: number | null, enabled = true) =>
      flows.create({ name, enabled, scope: resourceId === null ? 'global' : 'resource', resourceId });
    const [enabled, disabled, laserMain, laserSecond, laserOff, drillMain] = await flows.save([
      named('On', null),
      named('Off', null, false),
      named('Main flow', laser.id),
      named('Second', laser.id),
      named('Switched off', laser.id, false),
      named('Main flow', drill.id),
    ]);
    enabledFlowId = enabled.id;
    disabledFlowId = disabled.id;
    laserFlowId = laserMain.id;
    laserSecondFlowId = laserSecond.id;
    laserOffFlowId = laserOff.id;
    drillFlowId = drillMain.id;

    const node = (id: string, flow: Flow, nodeType = type) =>
      nodes.create({
        id,
        type: nodeType,
        position: { x: 0, y: 0 },
        data: {},
        resourceId: flow.resourceId,
        flowId: flow.id,
      });
    await nodes.save([
      node('laser-own', laserMain),
      node('laser-second', laserSecond),
      node('laser-off', laserOff),
      node('drill-own', drillMain),
      node('global-on', enabled),
      node('global-off', disabled),
      node('global-on-other-type', enabled, ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STOPPED),
      node('laser-button', laserMain, ResourceFlowNodeType.INPUT_BUTTON),
      node('laser-off-button', laserOff, ResourceFlowNodeType.INPUT_BUTTON),
    ]);

    const edges = source.getRepository(ResourceFlowEdge);
    const edge = (id: string, source: string, target: string, flow: Flow, handle: string | null) =>
      edges.create({
        id,
        source,
        target,
        sourceHandle: handle,
        targetHandle: null,
        resourceId: flow.resourceId,
        flowId: flow.id,
      });
    await edges.save([
      edge('e-laser', 'laser-own', 'laser-target', laserMain, 'output'),
      edge('e-laser-legacy', 'laser-own', 'laser-legacy', laserMain, null),
      edge('e-laser-failure', 'laser-own', 'laser-failure', laserMain, 'failure'),
      edge('e-drill', 'drill-own', 'drill-target', drillMain, 'output'),
      // Same source id in other flows (of another resource and of the same one): never followed from the laser's node.
      edge('e-drill-same-source-legacy', 'laser-own', 'drill-target', drillMain, null),
      edge('e-second-same-source', 'laser-own', 'laser-second', laserSecond, 'output'),
      edge('e-global', 'global-on', 'global-target', enabled, 'output'),
      edge('e-global-legacy', 'global-on', 'global-legacy', enabled, null),
      edge('e-global-failure', 'global-on', 'global-failure', enabled, 'failure'),
      edge('e-global-true', 'global-on', 'global-true', enabled, 'output-true'),
      // Same source id on another canvas: never followed from the enabled flow's node.
      edge('e-foreign-output', 'global-on', 'foreign', disabled, 'output'),
      edge('e-foreign-legacy', 'global-on', 'foreign', disabled, null),
      edge('e-foreign-failure', 'global-on', 'foreign', disabled, 'failure'),
    ]);
  });

  afterAll(async () => {
    await closeTestDataSource(source);
  });

  it('finds one node by its ID, only while its flow is enabled', async () => {
    expect(await store.findTriggerNode('laser-own')).toMatchObject({ id: 'laser-own', type, flowId: laserFlowId });
    expect(await store.findTriggerNode('global-on')).toMatchObject({ flowId: enabledFlowId, resourceId: null });
    expect(await store.findTriggerNode('laser-off')).toBeNull();
    expect(await store.findTriggerNode('global-off')).toBeNull();
    expect(await store.findTriggerNode('no-such-node')).toBeNull();
  });

  it('finds the nodes of every enabled flow', async () => {
    expect(ids(await store.findTriggerNodes(type))).toEqual(['drill-own', 'global-on', 'laser-own', 'laser-second']);
  });

  it("finds the nodes of all the resource's enabled flows plus those of enabled global flows", async () => {
    expect(ids(await store.findTriggerNodesForResource(laserId, type))).toEqual([
      'global-on',
      'laser-own',
      'laser-second',
    ]);
  });

  it('reads through the caller transaction', async () => {
    await source
      .transaction(async (manager) => {
        await manager.getRepository(ResourceFlowNode).save({
          id: 'uncommitted',
          type,
          position: { x: 0, y: 0 },
          data: {},
          resourceId: drillId,
          flowId: drillFlowId,
        });
        expect(ids(await store.findTriggerNodes(type, legacyEngineTransactionScope(manager)))).toContain('uncommitted');
        expect(ids(await store.findTriggerNodes(type))).not.toContain('uncommitted');
        throw new Error('roll back');
      })
      .catch(() => undefined);
  });

  it('pages plugin trigger nodes with the same semantics in one query', async () => {
    const page = async (after: string | undefined, size: number) =>
      (await store.findPluginTriggerPage(type, after, size)).map((node) => node.id);

    expect(await page(undefined, 100)).toEqual(['drill-own', 'global-on', 'laser-own', 'laser-second']);
    expect(await page(undefined, 2)).toEqual(['drill-own', 'global-on']);
    expect(await page('global-on', 2)).toEqual(['laser-own', 'laser-second']);
  });

  it('finds variable trigger nodes of one resource, or of all resources, plus enabled global ones', async () => {
    const nodes = source.getRepository(ResourceFlowNode);
    const variable = ResourceFlowNodeType.INPUT_VARIABLE_CHANGED;
    const at = (id: string, resourceId: number | null, flowId: number) =>
      nodes.create({ id, type: variable, position: { x: 0, y: 0 }, data: {}, resourceId, flowId });
    await nodes.save([
      at('var-laser', laserId, laserFlowId),
      at('var-laser-second', laserId, laserSecondFlowId),
      at('var-laser-off', laserId, laserOffFlowId),
      at('var-drill', drillId, drillFlowId),
      at('var-global', null, enabledFlowId),
    ]);

    expect(ids(await store.findVariableTriggerNodes(laserId))).toEqual(['var-global', 'var-laser', 'var-laser-second']);
    expect(ids(await store.findVariableTriggerNodes(null))).toEqual([
      'var-drill',
      'var-global',
      'var-laser',
      'var-laser-second',
    ]);
  });

  it('follows edges only inside the flow of the node', async () => {
    const [laserNode] = await store
      .findTriggerNodesForResource(laserId, type)
      .then((nodes) => nodes.filter((node) => node.id === 'laser-own'));
    const [globalNode] = await store
      .findTriggerNodes(type)
      .then((nodes) => nodes.filter((node) => node.id === 'global-on'));

    expect(ids(await store.findOutgoingEdges(laserNode, 'output'))).toEqual(['e-laser', 'e-laser-legacy']);
    expect(ids(await store.findOutgoingEdges(laserNode, 'failure'))).toEqual(['e-laser-failure']);
    expect(ids(await store.findOutgoingEdges(globalNode, 'output'))).toEqual(['e-global', 'e-global-legacy']);
    expect(ids(await store.findOutgoingEdges(globalNode, 'failure'))).toEqual(['e-global-failure']);
    expect(ids(await store.findOutgoingEdges(globalNode, 'output-true'))).toEqual(['e-global-true']);
    expect(await store.findOutgoingEdges(globalNode, 'output-false')).toEqual([]);
    // A JavaScript caller without a handle gets the default output, never every edge.
    expect(ids(await store.findOutgoingEdges(globalNode, undefined as unknown as string))).toEqual([
      'e-global',
      'e-global-legacy',
    ]);
  });

  it('follows the edges of another canvas only from that canvas', async () => {
    const nodes = source.getRepository(ResourceFlowNode);
    const globalOn = await nodes.findOneByOrFail({ id: 'global-on' });
    const onDisabledCanvas = { ...globalOn, position: { ...globalOn.position }, flowId: disabledFlowId };

    expect(ids(await store.findOutgoingEdges(onDisabledCanvas, 'output'))).toEqual([
      'e-foreign-legacy',
      'e-foreign-output',
    ]);
    expect(ids(await store.findOutgoingEdges(onDisabledCanvas, 'failure'))).toEqual(['e-foreign-failure']);
  });

  it('finds a node on the canvas of another node and nothing on a foreign canvas', async () => {
    const nodes = source.getRepository(ResourceFlowNode);
    const laserNode = await nodes.findOneByOrFail({ id: 'laser-own' });
    const record = { ...laserNode, position: { ...laserNode.position } };

    expect((await store.findNodeOnCanvasOf(record, 'laser-button'))?.id).toBe('laser-button');
    expect(await store.findNodeOnCanvasOf(record, 'drill-own')).toBeNull();
    expect(await store.findNodeOnCanvasOf(record, 'global-on')).toBeNull();
  });

  it("finds a button only in the resource's enabled flows", async () => {
    expect((await store.findButton(laserId, 'laser-button'))?.id).toBe('laser-button');
    expect(await store.findButton(drillId, 'laser-button')).toBeNull();
    expect(await store.findButton(laserId, 'laser-off-button')).toBeNull();
  });

  it('lists the buttons of the enabled flows of the given resources, without other data than the label', async () => {
    const nodes = source.getRepository(ResourceFlowNode);
    await nodes.update({ id: 'laser-button' }, { data: { label: 'Fan', note: 'internal' } });
    try {
      expect(await store.findButtons([laserId, drillId])).toEqual([
        expect.objectContaining({ id: 'laser-button', data: { label: 'Fan' }, resourceId: laserId }),
      ]);
      expect(await store.findButtons([drillId])).toEqual([]);
      expect(await store.findButtons([])).toEqual([]);
    } finally {
      await nodes.update({ id: 'laser-button' }, { data: {} });
    }
  });

  it('pairs no-activity nodes with machines that have an active session', async () => {
    const noActivity = ResourceFlowNodeType.INPUT_RESOURCE_ACTIVITY_NO_ACTIVITY;
    const nodes = source.getRepository(ResourceFlowNode);
    const idle = (id: string, resourceId: number | null, flowId: number) =>
      nodes.create({ id, type: noActivity, position: { x: 0, y: 0 }, data: {}, resourceId, flowId });
    await nodes.save([
      idle('idle-laser', laserId, laserFlowId),
      idle('idle-laser-off', laserId, laserOffFlowId),
      idle('idle-drill', drillId, drillFlowId),
      idle('idle-global', null, enabledFlowId),
    ]);
    expect(await store.findInactivityTargets()).toEqual([]);

    const users = source.getRepository(User);
    const user = await users.save(users.create({ username: 'u', email: 'u@example.com' } as User));
    const usages = source.getRepository(ResourceUsage);
    await usages.save(
      usages.create({
        resourceId: laserId,
        userId: user.id,
        usageAction: ResourceUsageAction.Usage,
        startTime: new Date(),
        isFinalized: true,
        lifecyclePending: false,
      } as never),
    );

    const pairs = (await store.findInactivityTargets()).map((pair) => `${pair.node.id}:${pair.resourceId}`).sort();
    expect(pairs).toEqual([`idle-global:${laserId}`, `idle-laser:${laserId}`]);

    // A flow someone edits stays in the list, marked, so its schedule survives the pause.
    const flows = source.getRepository(Flow);
    await flows.update({ id: laserFlowId }, { editLeaseUntil: new Date(Date.now() + 60_000) });
    try {
      const marked = (await store.findInactivityTargets()).map((pair) => `${pair.node.id}:${pair.paused}`).sort();
      expect(marked).toEqual(['idle-global:false', 'idle-laser:true']);
    } finally {
      await flows.update({ id: laserFlowId }, { editLeaseUntil: null });
    }
  });

  it('finds the heartbeat nodes of enabled flows and marks those of the flows someone edits', async () => {
    const nodes = source.getRepository(ResourceFlowNode);
    const heartbeat = (id: string, resourceId: number | null, flowId: number) =>
      nodes.create({
        id,
        type: ResourceFlowNodeType.OUTPUT_RESOURCE_HEALTH_HEARTBEAT,
        position: { x: 0, y: 0 },
        data: {},
        resourceId,
        flowId,
      });
    await nodes.save([
      heartbeat('beat-laser', laserId, laserFlowId),
      heartbeat('beat-laser-off', laserId, laserOffFlowId),
      heartbeat('beat-global', null, enabledFlowId),
      heartbeat('beat-global-off', null, disabledFlowId),
    ]);
    const found = async () => (await store.findHeartbeatNodes()).map(({ node, paused }) => `${node.id}:${paused}`);
    expect((await found()).sort()).toEqual(['beat-global:false', 'beat-laser:false']);

    const flows = source.getRepository(Flow);
    await flows.update({ id: enabledFlowId }, { editLeaseUntil: new Date(Date.now() + 60_000) });
    try {
      expect((await found()).sort()).toEqual(['beat-global:true', 'beat-laser:false']);
      // The unsaved canvas of a waiting test watches nothing.
      const leases = new TypeOrmFlowEditLeaseStore(source);
      const now = new Date();
      const soon = new Date(now.getTime() + 60_000);
      await leases.acquire(enabledFlowId, { userId: 1, displayName: 'Editor' }, now, soon);
      const draft = {
        nodes: [
          {
            id: 'beat-draft',
            type: ResourceFlowNodeType.OUTPUT_RESOURCE_HEALTH_HEARTBEAT,
            position: { x: 0, y: 0 },
            data: {},
          },
        ],
        edges: [],
      };
      const test = {
        id: 'test',
        startedAt: now.toISOString(),
        expiresAt: soon.toISOString(),
        targetNodeId: null,
        claimedAt: null,
        finishedAt: null,
        failed: null,
      };
      expect(await leases.setTest(enabledFlowId, 1, now, test, draft as never)).toBe(true);
      expect(await leases.armedTests(now)).toHaveLength(1);
      expect((await found()).sort()).toEqual(['beat-global:true', 'beat-laser:false']);
      // A lease that ran out pauses nothing.
      await flows.update({ id: enabledFlowId }, { editLeaseUntil: new Date(Date.now() - 1_000) });
      expect((await found()).sort()).toEqual(['beat-global:false', 'beat-laser:false']);
    } finally {
      await flows.update({ id: enabledFlowId }, { editLeaseUntil: null, editLease: null, editTestDraft: null });
    }
  });

  it('reads the resource a run acts on', async () => {
    expect(await store.findResource(laserId)).toEqual({
      id: laserId,
      name: 'Laser',
      type: ResourceType.Machine,
      metadata: { zone: 'A' },
      accessOnly: false,
    });
    expect((await store.findResource(drillId))?.metadata).toBeNull();
    expect(await store.findResource(999_999)).toBeNull();
  });

  it('reads only the columns a run uses, not the documentation', async () => {
    const findOne = jest.spyOn(source.manager.getRepository(Resource), 'findOne');
    await store.findResource(laserId);
    expect(findOne).toHaveBeenCalledWith(
      expect.objectContaining({ select: { id: true, name: true, type: true, metadata: true, accessOnly: true } }),
    );
  });
});
