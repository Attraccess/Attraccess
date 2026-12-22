import { Flow, Resource, ResourceFlowNode } from '@attraccess/database-entities';
import { ResourceFlowNodeType, ResourceType } from '@attraccess/application-models';
import { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { legacyEngineTransactionScope } from '../common/legacy-engine-transaction';
import { unitOfWorkFor } from '../shared-unit-of-work';
import { TypeOrmFlowGraphStore } from './typeorm-flow-graph.store';
import { TypeOrmFlowTriggerStore } from './typeorm-flow-trigger.store';
import { TypeOrmFlowEditLeaseStore } from './typeorm-flow-edit-lease.store';

const LINK_IN = ResourceFlowNodeType.LINK_IN;
const VARIABLE_CHANGED = ResourceFlowNodeType.INPUT_VARIABLE_CHANGED;

// The lookups behind "Send to flow" / "Receive from flow" and flow-scoped variable triggers, on real PostgreSQL.
describe('flow link and flow trigger lookups (PostgreSQL)', () => {
  let source: DataSource;
  let triggers: TypeOrmFlowTriggerStore;
  let graph: TypeOrmFlowGraphStore;
  let laserId: number;
  let drillId: number;
  let globalOn: Flow;
  let globalOff: Flow;
  let laserMain: Flow;
  let laserOff: Flow;
  let drillMain: Flow;

  const ids = (nodes: Array<{ id: string }>) => nodes.map((node) => node.id).sort();
  const nodeIds = (locations: Array<{ nodeId: string }>) => locations.map((location) => location.nodeId).sort();

  beforeAll(async () => {
    source = await createTestDataSource();
    triggers = new TypeOrmFlowTriggerStore(source, new TypeOrmFlowEditLeaseStore(source));
    graph = new TypeOrmFlowGraphStore(source, unitOfWorkFor(source), { record: jest.fn() } as never);
    const resources = source.getRepository(Resource);
    const flows = source.getRepository(Flow);
    const nodes = source.getRepository(ResourceFlowNode);

    const [laser, drill] = await resources.save([
      resources.create({ name: 'Laser', type: ResourceType.Machine }),
      resources.create({ name: 'Drill', type: ResourceType.Machine }),
    ]);
    laserId = laser.id;
    drillId = drill.id;
    const flow = (name: string, resourceId: number | null, enabled = true) =>
      flows.save(flows.create({ name, enabled, scope: resourceId === null ? 'global' : 'resource', resourceId }));
    // One after the other, so the ids rise in this order.
    globalOn = await flow('Notify', null);
    globalOff = await flow('Silent', null, false);
    laserMain = await flow('Main flow', laser.id);
    laserOff = await flow('Night mode', laser.id, false);
    drillMain = await flow('Main flow', drill.id);

    const node = (id: string, owner: Flow, type: ResourceFlowNodeType, data: object = {}) =>
      nodes.create({ id, type, position: { x: 0, y: 0 }, data, resourceId: owner.resourceId, flowId: owner.id });
    await nodes.save([
      node('in-laser', laserMain, LINK_IN, { name: '  Power off ' }),
      node('in-laser-other', laserMain, LINK_IN, { name: 'Other' }),
      node('in-laser-off', laserOff, LINK_IN, { name: 'Power off' }),
      node('in-drill', drillMain, LINK_IN, { name: 'Power off' }),
      node('in-global', globalOn, LINK_IN, { name: 'Power off' }),
      node('in-global-off', globalOff, LINK_IN, { name: 'Quiet' }),
      // Not a receiver, even with a "name" in its data.
      node('laser-button', laserMain, ResourceFlowNodeType.INPUT_BUTTON, { label: 'Off', name: 'Power off' }),
      node('var-laser', laserMain, VARIABLE_CHANGED),
      node('var-laser-off', laserOff, VARIABLE_CHANGED),
      node('var-drill', drillMain, VARIABLE_CHANGED),
      node('var-global', globalOn, VARIABLE_CHANGED),
      node('var-global-off', globalOff, VARIABLE_CHANGED),
    ]);
  });

  afterAll(async () => {
    await closeTestDataSource(source);
  });

  /** Runs `work` in a transaction with a receiver that is not committed, then rolls back. */
  const withUncommittedReceiver = async (
    work: (scope: ReturnType<typeof legacyEngineTransactionScope>) => Promise<void>,
  ) => {
    let ran = false;
    await source
      .transaction(async (manager) => {
        await manager.getRepository(ResourceFlowNode).save({
          id: 'in-uncommitted',
          type: LINK_IN,
          position: { x: 0, y: 0 },
          data: { name: 'Power off' },
          resourceId: laserId,
          flowId: laserMain.id,
        });
        await work(legacyEngineTransactionScope(manager));
        ran = true;
        throw new Error('roll back');
      })
      .catch((error: Error) => {
        if (error.message !== 'roll back') throw error;
      });
    expect(ran).toBe(true);
  };

  describe('findLinkReceiver', () => {
    it('finds a receive node with its flow, switched on or off', async () => {
      expect(await triggers.findLinkReceiver(laserMain.id, 'in-laser')).toEqual({
        node: expect.objectContaining({ id: 'in-laser', type: LINK_IN, flowId: laserMain.id, resourceId: laserId }),
        flow: { id: laserMain.id, name: 'Main flow', enabled: true, paused: false },
      });
      expect((await triggers.findLinkReceiver(laserOff.id, 'in-laser-off'))?.flow).toEqual({
        id: laserOff.id,
        name: 'Night mode',
        enabled: false,
        paused: false,
      });
      expect((await triggers.findLinkReceiver(globalOn.id, 'in-global'))?.node.resourceId).toBeNull();
    });

    it('finds nothing for a node of another flow, a node that is no receiver or a missing node', async () => {
      expect(await triggers.findLinkReceiver(drillMain.id, 'in-laser')).toBeNull();
      expect(await triggers.findLinkReceiver(globalOn.id, 'in-laser')).toBeNull();
      expect(await triggers.findLinkReceiver(laserMain.id, 'laser-button')).toBeNull();
      expect(await triggers.findLinkReceiver(laserMain.id, 'var-laser')).toBeNull();
      expect(await triggers.findLinkReceiver(laserMain.id, 'missing')).toBeNull();
    });

    it('reads inside the caller transaction', async () => {
      await withUncommittedReceiver(async (scope) => {
        expect((await triggers.findLinkReceiver(laserMain.id, 'in-uncommitted', scope))?.node.id).toBe(
          'in-uncommitted',
        );
        expect(await triggers.findLinkReceiver(laserMain.id, 'in-uncommitted')).toBeNull();
      });
      expect(await triggers.findLinkReceiver(laserMain.id, 'in-uncommitted')).toBeNull();
    });
  });

  describe('findLinkReceiversByName', () => {
    it("finds the receivers of that name in the resource's flows, switched off ones included, with trimmed names", async () => {
      const found = await triggers.findLinkReceiversByName(laserId, 'Power off');

      expect(found.map(({ node, flow }) => [node.id, flow.id, flow.enabled])).toEqual([
        ['in-laser', laserMain.id, true],
        ['in-laser-off', laserOff.id, false],
      ]);
    });

    it('never finds receivers of another resource or of global flows', async () => {
      expect(ids((await triggers.findLinkReceiversByName(drillId, 'Power off')).map(({ node }) => node))).toEqual([
        'in-drill',
      ]);
      expect(await triggers.findLinkReceiversByName(drillId, 'Other')).toEqual([]);
      expect(await triggers.findLinkReceiversByName(laserId, 'Quiet')).toEqual([]);
      expect(await triggers.findLinkReceiversByName(laserId, 'Nobody')).toEqual([]);
    });

    it('reads inside the caller transaction', async () => {
      await withUncommittedReceiver(async (scope) => {
        expect(ids((await triggers.findLinkReceiversByName(laserId, 'Power off', scope)).map((r) => r.node))).toEqual([
          'in-laser',
          'in-laser-off',
          'in-uncommitted',
        ]);
      });
    });
  });

  describe('findVariableTriggerNodes with a flow', () => {
    it('finds only the nodes of that flow, and none of a switched-off flow', async () => {
      expect(ids(await triggers.findVariableTriggerNodes(null, laserMain.id))).toEqual(['var-laser']);
      expect(ids(await triggers.findVariableTriggerNodes(null, drillMain.id))).toEqual(['var-drill']);
      expect(ids(await triggers.findVariableTriggerNodes(null, globalOn.id))).toEqual(['var-global']);
      expect(await triggers.findVariableTriggerNodes(null, laserOff.id)).toEqual([]);
      expect(await triggers.findVariableTriggerNodes(null, globalOff.id)).toEqual([]);
    });

    it('ignores the resource when a flow is given', async () => {
      expect(ids(await triggers.findVariableTriggerNodes(laserId, drillMain.id))).toEqual(['var-drill']);
      expect(ids(await triggers.findVariableTriggerNodes(laserId, globalOn.id))).toEqual(['var-global']);
    });
  });

  describe('graph.locateNodes', () => {
    it('locates nodes in the flow named, with the trimmed receiver name, the flow and the resource name', async () => {
      const located = await graph.locateNodes([
        { flowId: laserMain.id, nodeId: 'in-laser' },
        { flowId: globalOn.id, nodeId: 'in-global' },
        { flowId: laserMain.id, nodeId: 'laser-button' },
      ]);
      const byId = new Map(located.map((location) => [location.nodeId, location]));

      expect(byId.get('in-laser')).toEqual({
        nodeId: 'in-laser',
        nodeType: LINK_IN,
        receiverName: 'Power off',
        flow: expect.objectContaining({ id: laserMain.id, scope: 'resource', resourceId: laserId, enabled: true }),
        resourceName: 'Laser',
      });
      expect(byId.get('in-global')).toMatchObject({
        receiverName: 'Power off',
        flow: expect.objectContaining({ id: globalOn.id, scope: 'global', resourceId: null }),
        resourceName: null,
      });
      // A node that is no receiver has no receiver name, whatever its data holds.
      expect(byId.get('laser-button')).toMatchObject({
        nodeType: ResourceFlowNodeType.INPUT_BUTTON,
        receiverName: null,
      });
      expect(located).toHaveLength(3);
    });

    it('leaves out a node asked for in the wrong flow and a missing node', async () => {
      expect(
        await graph.locateNodes([
          { flowId: drillMain.id, nodeId: 'in-laser' },
          { flowId: laserMain.id, nodeId: 'missing' },
        ]),
      ).toEqual([]);
      expect(await graph.locateNodes([])).toEqual([]);
    });
  });

  describe('graph.listLinkReceivers', () => {
    it('lists the receivers of the global flows, switched off ones included', async () => {
      expect(nodeIds(await graph.listLinkReceivers({ global: true }))).toEqual(['in-global', 'in-global-off']);
    });

    it("lists the receivers of one resource's flows only, oldest flow first", async () => {
      const listed = await graph.listLinkReceivers({ resourceId: laserId });

      expect(listed.map((location) => location.nodeId)).toEqual(['in-laser', 'in-laser-other', 'in-laser-off']);
      expect(listed.map((location) => location.receiverName)).toEqual(['Power off', 'Other', 'Power off']);
      expect(listed.every((location) => location.resourceName === 'Laser')).toBe(true);
    });

    it("lists a resource's receivers together with the global ones", async () => {
      const listed = await graph.listLinkReceivers({ resourceId: laserId, global: true });

      expect(listed.map((location) => location.nodeId)).toEqual([
        'in-global',
        'in-global-off',
        'in-laser',
        'in-laser-other',
        'in-laser-off',
      ]);
    });

    it('lists the receivers of every resource with allResources', async () => {
      expect(nodeIds(await graph.listLinkReceivers({ allResources: true }))).toEqual([
        'in-drill',
        'in-laser',
        'in-laser-off',
        'in-laser-other',
      ]);
      expect(nodeIds(await graph.listLinkReceivers({ global: true, allResources: true }))).toEqual([
        'in-drill',
        'in-global',
        'in-global-off',
        'in-laser',
        'in-laser-off',
        'in-laser-other',
      ]);
    });

    it('lists nothing without a filter', async () => {
      expect(await graph.listLinkReceivers({})).toEqual([]);
    });
  });
});
