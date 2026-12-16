import { ResourceType, toGraph } from '@attraccess/application-models';
import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DeviceFlowRig } from '../../devices/testing/device-flow-rig.test-fixture';
import { EncryptionService } from '../../encryption/encryption.service';
import { FakeFlowGraphStore, FakeFlowResourceDirectory } from './fixtures/fake-flow-graph-store.test-fixture';
import { GLOBAL_FLOWS, flowsOfResource, NamedFlowsService } from './named-flows.service';
import { ResourceFlowsService } from './resource-flows.service';

const ACTOR = { id: 1, authenticationMethod: 'session' } as const;
const position = { x: 0, y: 0 };
const wizardGraph = toGraph({
  devices: [{ provider: 'custom', deviceId: 'plug', part: 'main', start: { action: 'on', args: {} }, end: null }],
  healthMonitoring: false,
});

describe('the editor mode of a flow', () => {
  const rig = new DeviceFlowRig();
  let graph: FakeFlowGraphStore;
  let flows: NamedFlowsService;

  beforeEach(() => {
    graph = new FakeFlowGraphStore();
    const directory = new FakeFlowResourceDirectory();
    directory.addResource(1);
    directory.addResource(2, { type: ResourceType.Door });
    const rules = new ResourceFlowsService(graph, directory, rig.schemas);
    const encryption = new EncryptionService(new ConfigService({ app: { AUTH_SESSION_SECRET: 'a secret' } }));
    flows = new NamedFlowsService(
      graph,
      rules,
      { record: jest.fn() } as never,
      directory,
      { emit: jest.fn() } as never,
      encryption,
    );
  });
  afterAll(() => rig.stop());

  const seed = (resourceId: number | null, mode: 'simple' | 'advanced' = 'advanced') => {
    const flow = graph.addFlow({
      name: 'Flow',
      editorMode: mode,
      ...(resourceId === null ? {} : { scope: 'resource' as const, resourceId }),
    });
    return flow;
  };
  const store = (flowId: number, resourceId: number | null, extra = false) => {
    for (const node of [
      ...wizardGraph.nodes,
      ...(extra ? [{ id: 'x', type: 'processing.wait', position, data: {} }] : []),
    ]) {
      graph.addNode({ ...node, flowId, resourceId, type: node.type as never, data: node.data ?? {} });
    }
    for (const edge of wizardGraph.edges)
      graph.addEdge({ ...edge, flowId, resourceId, sourceHandle: 'output', targetHandle: 'input' });
  };

  describe('on creation', () => {
    it.each([
      ['a machine', flowsOfResource(1), 'simple'],
      ['a door', flowsOfResource(2), 'advanced'],
      ['global flows', GLOBAL_FLOWS, 'advanced'],
    ] as const)('starts a flow of %s as %s', async (_name, owner, mode) => {
      expect((await flows.create(owner, { name: 'New' }, ACTOR)).editorMode).toBe(mode);
    });
  });

  describe('switching to simple', () => {
    it('accepts a flow whose graph fits, and an empty flow', async () => {
      const fitting = seed(1);
      store(fitting.id, 1);
      const empty = seed(1);
      expect((await flows.update(flowsOfResource(1), fitting.id, { editorMode: 'simple' }, ACTOR)).editorMode).toBe(
        'simple',
      );
      expect((await flows.update(flowsOfResource(1), empty.id, { editorMode: 'simple' }, ACTOR)).editorMode).toBe(
        'simple',
      );
    });

    it('refuses a graph that does not fit', async () => {
      const flow = seed(1);
      store(flow.id, 1, true);
      const refused = flows.update(flowsOfResource(1), flow.id, { editorMode: 'simple' }, ACTOR);
      await expect(refused).rejects.toBeInstanceOf(BadRequestException);
      await expect(refused).rejects.toThrow('cannot show');
      expect(graph.flows.find(({ id }) => id === flow.id)?.editorMode).toBe('advanced');
    });

    it('refuses global flows and flows of a door', async () => {
      const global = seed(null);
      const door = seed(2);
      await expect(flows.update(GLOBAL_FLOWS, global.id, { editorMode: 'simple' }, ACTOR)).rejects.toThrow(
        'always edited on the canvas',
      );
      await expect(flows.update(flowsOfResource(2), door.id, { editorMode: 'simple' }, ACTOR)).rejects.toThrow('doors');
    });

    it('goes back to advanced at any time', async () => {
      const flow = seed(1, 'simple');
      expect((await flows.update(flowsOfResource(1), flow.id, { editorMode: 'advanced' }, ACTOR)).editorMode).toBe(
        'advanced',
      );
    });
  });

  describe('saving a canvas', () => {
    it('moves a simple flow to advanced when the graph no longer fits', async () => {
      const flow = seed(1, 'simple');
      await flows.saveCanvas(
        flowsOfResource(1),
        flow.id,
        { nodes: [{ id: 'w', type: 'processing.wait', position, data: { seconds: 2 } }], edges: [] } as never,
        ACTOR,
      );
      expect((await flows.get(flowsOfResource(1), flow.id)).editorMode).toBe('advanced');
    });

    it('keeps a simple flow simple when the graph still fits', async () => {
      const flow = seed(1, 'simple');
      await flows.saveCanvas(flowsOfResource(1), flow.id, { nodes: [], edges: [] }, ACTOR);
      expect((await flows.get(flowsOfResource(1), flow.id)).editorMode).toBe('simple');
    });

    it('leaves an advanced flow advanced when the graph fits', async () => {
      const flow = seed(1);
      await flows.saveCanvas(flowsOfResource(1), flow.id, { nodes: [], edges: [] }, ACTOR);
      expect((await flows.get(flowsOfResource(1), flow.id)).editorMode).toBe('advanced');
    });
  });
});
