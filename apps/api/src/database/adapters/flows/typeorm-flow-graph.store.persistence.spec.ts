import { Resource, ResourceMeter, ResourceFlowEdge, ResourceFlowNode } from '@attraccess/database-entities';
import { ResourceFlowNodeType, ResourceFlowVariableScope, ResourceType } from '@attraccess/application-models';
import type { FlowCanvasInput } from '@attraccess/application-models';
import type { AuditEvent } from '../../../audit/recorder/audit-event';
import { FlowCanvasIdConflictError } from '../../../resources/flows/flow-graph.port';
import { PostgresDatabaseFixture } from '../postgres-database.test-fixture';
import { unitOfWorkFor } from '../shared-unit-of-work';
import type { TransactionScope } from '../../unit-of-work';
import { TypeOrmFlowGraphStore } from './typeorm-flow-graph.store';
import { TypeOrmFlowResourceDirectory } from './typeorm-flow-resource-directory';
import { TypeOrmFlowVariableStore } from './typeorm-flow-variable.store';

jest.setTimeout(30_000);

const canvas = (prefix: string, count = 2): FlowCanvasInput => ({
  nodes: Array.from({ length: count }, (_unused, index) => ({
    id: `${prefix}-n${index}`,
    type: ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED,
    position: { x: index, y: 2 * index },
    data: { index },
  })),
  edges:
    count > 1
      ? [
          {
            id: `${prefix}-e0`,
            source: `${prefix}-n0`,
            sourceHandle: 'out',
            target: `${prefix}-n1`,
            targetHandle: null,
          },
        ]
      : [],
});

const event = (id: number): AuditEvent => ({
  domain: 'resource',
  action: 'resource_flow.updated',
  actor: { id: 1, authenticationMethod: 'session' },
  subject: { type: 'resource', id },
  details: {},
});

describe('flow adapters on real PostgreSQL', () => {
  let fixture: PostgresDatabaseFixture;
  let audit: { record: jest.Mock };

  beforeEach(async () => {
    fixture = await PostgresDatabaseFixture.create();
    audit = { record: jest.fn().mockResolvedValue({ status: 'recorded' }) };
  });

  afterEach(async () => {
    await fixture.close();
  });

  const instance = async () => {
    const source = await fixture.open();
    const graph = new TypeOrmFlowGraphStore(source, unitOfWorkFor(source), audit as never);
    return { source, graph };
  };

  const newResource = async (source: Awaited<ReturnType<typeof instance>>['source'], name: string) => {
    const resources = source.getRepository(Resource);
    return (await resources.save(resources.create({ name, type: ResourceType.Machine }))).id;
  };

  const newFlow = async (
    graph: TypeOrmFlowGraphStore,
    resourceId: number,
    name = 'Main flow',
    enabled = true,
  ): Promise<number> =>
    (await graph.createFlow({ name, description: null, enabled }, { scope: 'resource', resourceId })).id;

  const resourceFlow = async (made: Awaited<ReturnType<typeof instance>>, name: string) => {
    const resourceId = await newResource(made.source, name);
    return { resourceId, flowId: await newFlow(made.graph, resourceId) };
  };

  const newGlobalFlow = (graph: TypeOrmFlowGraphStore, name: string, enabled = true) =>
    graph.createFlow({ name, description: null, enabled }, { scope: 'global' });

  describe('flow graph store', () => {
    describe('editor mode', () => {
      const modeOf = async (made: Awaited<ReturnType<typeof instance>>, resourceId: number, flowId: number) =>
        (await made.graph.findFlow(flowId, { scope: 'resource', resourceId }))?.editorMode;

      it('sets simple mode only when the canvas fits, and advanced at any time', async () => {
        const made = await instance();
        const { resourceId, flowId } = await resourceFlow(made, 'Mode');
        await made.graph.replaceCanvas(flowId, canvas('mode'), () => undefined);
        expect(await made.graph.setSimpleModeIfFits(flowId, () => false)).toBe(false);
        expect(await modeOf(made, resourceId, flowId)).toBe('advanced');
        const seen: number[] = [];
        expect(
          await made.graph.setSimpleModeIfFits(flowId, (current) => {
            seen.push(current.nodes.length);
            return true;
          }),
        ).toBe(true);
        expect(seen).toEqual([2]);
        expect(await modeOf(made, resourceId, flowId)).toBe('simple');
        await made.graph.setAdvancedMode(flowId);
        expect(await modeOf(made, resourceId, flowId)).toBe('advanced');
      });

      it('moves a simple flow to advanced with a canvas that does not fit, and leaves its other settings', async () => {
        const made = await instance();
        const { resourceId, flowId } = await resourceFlow(made, 'Downgrade');
        await made.graph.setSimpleModeIfFits(flowId, () => true);
        await made.graph.updateFlow({ id: flowId, name: 'Renamed', description: null, enabled: false });
        await made.graph.replaceCanvas(flowId, canvas('fits'), () => undefined, { fitsSimpleMode: () => true });
        expect(await modeOf(made, resourceId, flowId)).toBe('simple');
        await made.graph.replaceCanvas(flowId, canvas('extra'), () => undefined, { fitsSimpleMode: () => false });
        expect(await made.graph.findFlow(flowId, { scope: 'resource', resourceId })).toMatchObject({
          editorMode: 'advanced',
          name: 'Renamed',
          enabled: false,
        });
      });
    });

    it('keeps the fractional canvas positions the editor sends (dragging a node never yields whole numbers)', async () => {
      const made = await instance();
      const { graph } = made;
      const { flowId } = await resourceFlow(made, 'Dragged');
      const dragged = canvas('frac', 1);
      dragged.nodes[0].position = { x: 76.04591836734696, y: 127.94642857142858 };

      const result = await graph.replaceCanvas(flowId, dragged, () => undefined);

      expect(result?.saved.nodes[0].position).toEqual({ x: 76.04591836734696, y: 127.94642857142858 });
      const [stored] = await graph.loadCanvas(flowId).then((loaded) => loaded.nodes);
      expect(stored.position).toEqual({ x: 76.04591836734696, y: 127.94642857142858 });
    });

    it('replaces a canvas and returns the previous and the saved records, owned by the flow and its resource', async () => {
      const made = await instance();
      const { graph } = made;
      const { resourceId, flowId } = await resourceFlow(made, 'Laser');

      const first = await graph.replaceCanvas(flowId, canvas('a'), () => undefined);
      expect(first?.previous).toEqual({ nodes: [], edges: [] });
      expect(first?.saved.nodes.map((node) => node.id).sort()).toEqual(['a-n0', 'a-n1']);
      expect(first?.saved.nodes[0]).toEqual(
        expect.objectContaining({ resourceId, flowId, position: expect.any(Object) }),
      );
      expect(Object.keys(first?.saved.nodes[0] ?? {}).sort()).toEqual(
        ['createdAt', 'data', 'flowId', 'id', 'position', 'resourceId', 'type', 'updatedAt'].sort(),
      );
      expect(first?.saved.edges[0]).toEqual(
        expect.objectContaining({ id: 'a-e0', source: 'a-n0', sourceHandle: 'out', resourceId, flowId }),
      );

      const second = await graph.replaceCanvas(flowId, canvas('b', 1), () => undefined);
      expect(second?.previous.nodes.map((node) => node.id).sort()).toEqual(['a-n0', 'a-n1']);
      expect(await graph.loadCanvas(flowId)).toEqual({
        nodes: [expect.objectContaining({ id: 'b-n0', data: { index: 0 } })],
        edges: [],
      });
    });

    it('keeps the order of trigger nodes when a flow is renamed or switched', async () => {
      const made = await instance();
      const { graph } = made;
      const { resourceId, flowId } = await resourceFlow(made, 'Laser');
      const secondId = await newFlow(graph, resourceId, 'Second');
      const type = ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED;
      // Written out of order: the older flow comes first, then top to bottom.
      await graph.replaceCanvas(secondId, canvas('b', 1), () => undefined);
      await graph.replaceCanvas(flowId, canvas('a'), () => undefined);
      const order = async () => [
        (await graph.findResourceNodes(resourceId, type)).map((node) => node.id),
        (await graph.findNodesForResources([resourceId], type)).map((node) => node.id),
      ];
      const expected = ['a-n0', 'a-n1', 'b-n0'];
      expect(await order()).toEqual([expected, expected]);

      const flow = await graph.findFlow(flowId, { scope: 'resource', resourceId });
      if (!flow) throw new Error('flow missing');
      await graph.updateFlow({ ...flow, name: 'Renamed' });

      expect(await order()).toEqual([expected, expected]);
    });

    it('saves nothing for a flow that does not exist', async () => {
      const { source, graph } = await instance();

      expect(await graph.replaceCanvas(9999, canvas('gone'), () => event(1))).toBeNull();

      expect(await source.getRepository(ResourceFlowNode).count()).toBe(0);
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('records the audit event inside the transaction of the canvas write and builds it from the previous canvas', async () => {
      const made = await instance();
      const { source, graph } = made;
      const { resourceId, flowId } = await resourceFlow(made, 'Laser');
      await graph.replaceCanvas(flowId, canvas('a'), () => undefined);
      const seen: boolean[] = [];
      audit.record.mockImplementationOnce(async (_event: AuditEvent, scope: TransactionScope) => {
        seen.push(unitOfWorkFor(source).handleOf(scope).queryRunner?.isTransactionActive === true);
        return { status: 'recorded' };
      });

      await graph.replaceCanvas(flowId, canvas('b'), (previous) => {
        expect(previous.nodes).toHaveLength(2);
        return event(resourceId);
      });

      expect(seen).toEqual([true]);
    });

    it('rolls the canvas back with a failing audit write', async () => {
      const made = await instance();
      const { graph } = made;
      const { resourceId, flowId } = await resourceFlow(made, 'Laser');
      await graph.replaceCanvas(flowId, canvas('a'), () => undefined);
      audit.record.mockRejectedValueOnce(new Error('audit down'));

      await expect(graph.replaceCanvas(flowId, canvas('b'), () => event(resourceId))).rejects.toThrow('audit down');

      const kept = await graph.loadCanvas(flowId);
      expect(kept.nodes.map((node) => node.id).sort()).toEqual(['a-n0', 'a-n1']);
      expect(kept.edges.map((edge) => edge.id)).toEqual(['a-e0']);
    });

    it('rejects ids that another flow owns, of the same resource too, and keeps the previous canvas', async () => {
      const made = await instance();
      const { graph } = made;
      const laser = await resourceFlow(made, 'Laser');
      const second = await newFlow(graph, laser.resourceId, 'Second');
      await graph.replaceCanvas(laser.flowId, canvas('main'), () => undefined);
      await graph.replaceCanvas(second, canvas('second'), () => undefined);

      const stolen = canvas('main');
      stolen.nodes[0].id = 'second-n0';
      stolen.edges[0].id = 'second-e0';
      const error = await graph.replaceCanvas(laser.flowId, stolen, () => undefined).catch((caught) => caught);

      expect(error).toBeInstanceOf(FlowCanvasIdConflictError);
      expect(error.nodeIds).toEqual(['second-n0']);
      expect(error.edgeIds).toEqual(['second-e0']);
      expect((await graph.loadCanvas(laser.flowId)).nodes.map((node) => node.id).sort()).toEqual([
        'main-n0',
        'main-n1',
      ]);
      expect((await graph.loadCanvas(second)).nodes).toHaveLength(2);
    });

    it('leaves exactly one of two canvases when two connections replace the same canvas concurrently', async () => {
      const a = await instance();
      const b = await instance();
      const { flowId } = await resourceFlow(a, 'Laser');

      const results = await Promise.allSettled([
        a.graph.replaceCanvas(flowId, canvas('a', 3), () => undefined),
        b.graph.replaceCanvas(flowId, canvas('b', 3), () => undefined),
      ]);

      expect(results.every((result) => result.status === 'fulfilled')).toBe(true);
      const ids = (await a.graph.loadCanvas(flowId)).nodes.map((node) => node.id).sort();
      expect([
        ['a-n0', 'a-n1', 'a-n2'],
        ['b-n0', 'b-n1', 'b-n2'],
      ]).toContainEqual(ids);
      const edges = (await b.graph.loadCanvas(flowId)).edges.map((edge) => edge.id);
      expect(edges).toEqual([ids[0].startsWith('a') ? 'a-e0' : 'b-e0']);
    });

    it('serialises parallel saves of one canvas (advisory lock): no unique violation, no mix of both canvases', async () => {
      const a = await instance();
      const b = await instance();
      const c = await instance();
      const { flowId } = await resourceFlow(a, 'Laser');
      // The same ids in every save: without the lock the second delete cannot see the first save's rows and its
      // insert hits the primary key.
      for (let round = 0; round < 5; round++) {
        const results = await Promise.allSettled(
          [a, b, c].map(({ graph }, index) =>
            graph.replaceCanvas(flowId, canvas('same', 2 + (index % 2)), () => undefined),
          ),
        );
        expect(results.filter((result) => result.status === 'rejected')).toEqual([]);
        const saved = await a.graph.loadCanvas(flowId);
        expect(saved.nodes.length === 2 || saved.nodes.length === 3).toBe(true);
        expect(saved.edges.map((edge) => edge.id)).toEqual(['same-e0']);
      }
      expect(await a.source.getRepository(ResourceFlowNode).countBy({ flowId })).toBeLessThanOrEqual(3);
    });

    it('manages flows: create, update, list with node counts, delete with the canvas in the audit event', async () => {
      const { graph } = await instance();
      const flow = await newGlobalFlow(graph, 'Notify');
      const other = await graph.createFlow(
        { name: 'Another', description: 'text', enabled: false },
        { scope: 'global' },
      );
      expect(flow).toEqual(
        expect.objectContaining({
          name: 'Notify',
          description: null,
          enabled: true,
          scope: 'global',
          resourceId: null,
        }),
      );
      const global = { scope: 'global' } as const;

      const updated = await graph.updateFlow({ ...flow, name: 'Notify v2', enabled: false });
      expect(updated).toEqual(expect.objectContaining({ id: flow.id, name: 'Notify v2', enabled: false }));
      expect(await graph.findFlow(flow.id, global)).toEqual(expect.objectContaining({ name: 'Notify v2' }));
      expect(await graph.findFlow(9999, global)).toBeNull();

      await graph.replaceCanvas(flow.id, canvas('g'), () => undefined);
      expect((await graph.listFlows(global)).map((summary) => [summary.name, summary.nodeCount])).toEqual([
        ['Another', 0],
        ['Notify v2', 2],
      ]);
      const loaded = await graph.loadCanvas(flow.id);
      expect(loaded.nodes.every((node) => node.flowId === flow.id && node.resourceId === null)).toBe(true);
      expect(loaded.nodes).toHaveLength(2);
      expect(await graph.loadEnabledGlobalCanvases()).toEqual([]);

      let audited: unknown;
      const deleted = await graph.deleteFlow(flow.id, (deletedCanvas) => {
        audited = deletedCanvas;
        return event(flow.id);
      });
      expect(deleted).toBe(true);
      expect((audited as { nodes: unknown[] }).nodes).toHaveLength(2);
      expect(await graph.deleteFlow(flow.id, () => event(flow.id))).toBe(false);
      expect(audit.record).toHaveBeenCalledTimes(1);
      expect(await graph.findFlow(other.id, global)).not.toBeNull();
    });

    it("keeps a resource's flows apart from other resources' and global flows, listed by id", async () => {
      const made = await instance();
      const { source, graph } = made;
      const laser = await resourceFlow(made, 'Laser');
      const first = await newFlow(graph, laser.resourceId, 'Aaa listed second', false);
      const drill = await resourceFlow(made, 'Drill');
      const global = await newGlobalFlow(graph, 'Global');
      await graph.replaceCanvas(first, canvas('first'), () => undefined);
      const owner = { scope: 'resource', resourceId: laser.resourceId } as const;

      expect((await graph.listFlows(owner)).map((flow) => [flow.id, flow.nodeCount])).toEqual([
        [laser.flowId, 0],
        [first, 2],
      ]);
      expect(await graph.findFlow(drill.flowId, owner)).toBeNull();
      expect(await graph.findFlow(global.id, owner)).toBeNull();
      expect(await graph.findFlow(laser.flowId, { scope: 'global' })).toBeNull();
      expect((await graph.listFlows({ scope: 'global' })).map((flow) => flow.id)).toEqual([global.id]);
      // Only enabled flows are checked for shared machines.
      expect((await graph.loadEnabledResourceCanvases(laser.resourceId)).map(({ flow }) => flow.id)).toEqual([
        laser.flowId,
      ]);

      // Deleting the resource takes its flows and their canvases with it.
      await source.getRepository(Resource).delete(laser.resourceId);
      expect(await graph.listFlows(owner)).toEqual([]);
      expect(await source.getRepository(ResourceFlowNode).count()).toBe(0);
      expect(await source.getRepository(ResourceFlowEdge).count()).toBe(0);
      expect(await graph.findFlow(drill.flowId, { scope: 'resource', resourceId: drill.resourceId })).not.toBeNull();
    });

    it('loads enabled global flows with their own canvases, lowest id first', async () => {
      const { graph } = await instance();
      const first = await newGlobalFlow(graph, 'One');
      const second = await newGlobalFlow(graph, 'Two');
      await newGlobalFlow(graph, 'Off', false);
      await graph.replaceCanvas(first.id, canvas('one'), () => undefined);
      await graph.replaceCanvas(second.id, canvas('two', 1), () => undefined);

      const loaded = await graph.loadEnabledGlobalCanvases();

      expect(loaded.map(({ flow, canvas: own }) => [flow.name, own.nodes.length, own.edges.length])).toEqual([
        ['One', 2, 1],
        ['Two', 1, 0],
      ]);
      // Without edges for a caller that only looks at nodes.
      const nodesOnly = await graph.loadEnabledGlobalCanvases(undefined, { edges: false });
      expect(nodesOnly.map(({ canvas: own }) => [own.nodes.length, own.edges.length])).toEqual([
        [2, 0],
        [1, 0],
      ]);
    });

    it('finds nodes by type in the enabled flows of one resource or several', async () => {
      const made = await instance();
      const { source, graph } = made;
      const laser = await resourceFlow(made, 'Laser');
      const drill = await resourceFlow(made, 'Drill');
      const off = await newFlow(graph, laser.resourceId, 'Off', false);
      await graph.replaceCanvas(laser.flowId, canvas('laser'), () => undefined);
      await graph.replaceCanvas(drill.flowId, canvas('drill', 1), () => undefined);
      await graph.replaceCanvas(off, canvas('off', 1), () => undefined);
      const type = ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED;

      expect((await graph.findResourceNodes(laser.resourceId, type)).map((node) => node.id).sort()).toEqual([
        'laser-n0',
        'laser-n1',
      ]);
      expect(
        (await graph.findNodesForResources([laser.resourceId, drill.resourceId], type))
          .map((node) => node.resourceId)
          .sort(),
      ).toEqual([laser.resourceId, laser.resourceId, drill.resourceId].sort());
      expect(await graph.findNodesForResources([], type)).toEqual([]);
      expect(await source.getRepository(ResourceFlowEdge).count()).toBe(1);
    });

    it("reads a resource's nodes inside the caller's transaction, uncommitted writes included", async () => {
      const made = await instance();
      const uow = unitOfWorkFor(made.source);
      const graph = new TypeOrmFlowGraphStore(made.source, uow, audit as never);
      const laser = await resourceFlow(made, 'Laser');
      const type = ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED;

      const seen = await uow.run(async (scope) => {
        await uow.handleOf(scope).insert(ResourceFlowNode, {
          id: 'pending',
          resourceId: laser.resourceId,
          flowId: laser.flowId,
          type,
          position: { x: 0, y: 0 },
          data: {},
        });
        return graph.findResourceNodes(laser.resourceId, type, scope);
      });

      expect(seen.map((node) => node.id)).toEqual(['pending']);
    });
  });

  describe('flow variable store', () => {
    const GLOBAL = ResourceFlowVariableScope.GLOBAL;
    const RESOURCE = ResourceFlowVariableScope.RESOURCE;
    const FLOW = ResourceFlowVariableScope.FLOW;

    it('stores global, resource and flow variables apart, finds them by key and deletes them', async () => {
      const { source, graph } = await instance();
      const resourceId = await newResource(source, 'Laser');
      const flowId = await newFlow(graph, resourceId);
      const otherFlowId = await newFlow(graph, resourceId, 'Second flow');
      const store = new TypeOrmFlowVariableStore(source);
      const global = { scope: GLOBAL, resourceId: null, flowId: null, key: 'mode' };
      const own = { scope: RESOURCE, resourceId, flowId: null, key: 'mode' };
      const inFlow = { scope: FLOW, resourceId: null, flowId, key: 'mode' };
      const inOtherFlow = { ...inFlow, flowId: otherFlowId };

      const created = await store.save(global, '"day"', 'string', null);
      await store.save(own, '3', 'number', null);
      await store.save(inFlow, '"a"', 'string', null);
      await store.save(inOtherFlow, '"b"', 'string', null);
      expect(await store.find(global)).toEqual(created);
      expect(created).toEqual(expect.objectContaining({ id: expect.any(Number), value: '"day"', valueType: 'string' }));
      // The same key lives in every scope and every flow without touching the others.
      expect((await store.find(own))?.value).toBe('3');
      expect((await store.find(inFlow))?.value).toBe('"a"');
      expect((await store.find(inOtherFlow))?.value).toBe('"b"');

      const updated = await store.save(global, '"night"', 'string', created);
      expect(updated.id).toBe(created.id);
      expect((await store.find(global))?.value).toBe('"night"');

      expect(
        (await store.findVisibleTo({ resourceId, flowId })).map((row) => `${row.scope}:${row.value}`).sort(),
      ).toEqual(['flow:"a"', 'global:"night"', 'resource:3']);
      expect((await store.findVisibleTo({ resourceId: null, flowId: null })).map((row) => row.scope)).toEqual([GLOBAL]);
      expect((await store.list({ resourceId, flowId })).map((row) => row.scope)).toEqual([GLOBAL, RESOURCE, FLOW]);
      expect(
        (await store.findMany(GLOBAL, { resourceId: null, flowId: null }, ['mode', 'missing'])).map((row) => row.key),
      ).toEqual(['mode']);

      expect(await store.delete(global)).toBe(true);
      expect(await store.delete(global)).toBe(false);
      expect(await store.find(global)).toBeNull();
      expect(await store.find(own)).not.toBeNull();
      expect(await store.delete(inFlow)).toBe(true);
      expect(await store.find(inOtherFlow)).not.toBeNull();
    });

    it('deletes the variables of a flow with the flow', async () => {
      const { source, graph } = await instance();
      const resourceId = await newResource(source, 'Laser');
      const flowId = await newFlow(graph, resourceId);
      const store = new TypeOrmFlowVariableStore(source);
      const inFlow = { scope: FLOW, resourceId: null, flowId, key: 'step' };
      await store.save(inFlow, '2', 'number', null);

      await graph.deleteFlow(flowId, () => event(resourceId));

      expect(await store.find(inFlow)).toBeNull();
    });

    it('refuses an owner that does not match the scope', async () => {
      const { source, graph } = await instance();
      const resourceId = await newResource(source, 'Laser');
      const flowId = await newFlow(graph, resourceId);
      const insert = (scope: string, resource: number | null, flow: number | null) =>
        source.query(
          `INSERT INTO "resource_flow_variable" ("scope", "resourceId", "flowId", "key", "value", "valueType")
           VALUES ($1, $2, $3, 'k', '1', 'number')`,
          [scope, resource, flow],
        );

      await expect(insert('global', resourceId, null)).rejects.toThrow(/CHK_resource_flow_variable_owner/);
      await expect(insert('resource', null, null)).rejects.toThrow(/CHK_resource_flow_variable_owner/);
      await expect(insert('flow', resourceId, flowId)).rejects.toThrow(/CHK_resource_flow_variable_owner/);
      await expect(insert('flow', null, null)).rejects.toThrow(/CHK_resource_flow_variable_owner/);
    });

    it('keeps one row when connections first write the same global variable at the same time', async () => {
      const stores = [
        new TypeOrmFlowVariableStore((await instance()).source),
        new TypeOrmFlowVariableStore((await instance()).source),
      ];
      const global = { scope: GLOBAL, resourceId: null, flowId: null, key: 'race' };

      await Promise.all(
        Array.from({ length: 8 }, (_unused, index) =>
          stores[index % 2].save(global, JSON.stringify(index), 'number', null),
        ),
      );

      const rows = await stores[0].findMany(GLOBAL, { resourceId: null, flowId: null }, ['race']);
      expect(rows).toHaveLength(1);
    });
  });

  describe('flow resource directory', () => {
    it('reads resources and the meter ids of a resource', async () => {
      const { source } = await instance();
      const resourceId = await newResource(source, 'Laser');
      const directory = new TypeOrmFlowResourceDirectory(source);
      const meters = source.getRepository(ResourceMeter);
      const meter = await meters.save(meters.create({ resourceId, name: 'Energy', unit: 'kWh' } as ResourceMeter));

      expect(await directory.find(resourceId)).toEqual({
        id: resourceId,
        name: 'Laser',
        type: ResourceType.Machine,
        accessOnly: false,
        metadata: null,
      });
      expect(await directory.find(404)).toBeNull();
      expect(await directory.meterIds(resourceId)).toEqual([meter.id]);
      expect(await directory.meterIds(404)).toEqual([]);
      expect(await source.getRepository(ResourceFlowNode).count()).toBe(0);
    });
  });
});
