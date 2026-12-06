import { ResourceFlowNodeType } from '@attraccess/application-models';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { FakeFlowGraphStore, FakeFlowResourceDirectory } from './fixtures/fake-flow-graph-store.test-fixture';
import { ResourceFlowsService } from './resource-flows.service';
import { NamedFlowsService, flowsOfResource, GLOBAL_FLOWS } from './named-flows.service';

const LINK_IN = ResourceFlowNodeType.LINK_IN;
const LINK_OUT = ResourceFlowNodeType.LINK_OUT;

describe('"Send to flow" targets on save', () => {
  let graph: FakeFlowGraphStore;
  let service: ResourceFlowsService;
  const canSee = jest.fn(async (resourceId: number) => resourceId !== 9);

  // Resource 7 has the flows 1 and 2, resource 8 has flow 3, resource 9 has flow 4; flow 5 is global.
  beforeEach(() => {
    graph = new FakeFlowGraphStore();
    graph.addFlow({ name: 'Main flow', scope: 'resource', resourceId: 7 });
    graph.addFlow({ name: 'Second', scope: 'resource', resourceId: 7 });
    graph.addFlow({ name: 'Other machine', scope: 'resource', resourceId: 8 });
    graph.addFlow({ name: 'Hidden machine', scope: 'resource', resourceId: 9 });
    graph.addFlow({ name: 'Global' });
    graph.addNode({ id: 'r-second', type: LINK_IN, flowId: 2, resourceId: 7, data: { name: 'A' } });
    graph.addNode({ id: 'r-other', type: LINK_IN, flowId: 3, resourceId: 8, data: { name: 'B' } });
    graph.addNode({ id: 'r-hidden', type: LINK_IN, flowId: 4, resourceId: 9, data: { name: 'C' } });
    graph.addNode({ id: 'r-global', type: LINK_IN, flowId: 5, data: { name: 'D' } });
    graph.addNode({ id: 'not-a-receiver', type: ResourceFlowNodeType.INPUT_BUTTON, flowId: 2, resourceId: 7 });
    service = new ResourceFlowsService(graph, new FakeFlowResourceDirectory(), {} as never);
    canSee.mockClear();
  });

  const send = (data: object) => [{ id: 'out', type: LINK_OUT, data }];
  const fixed = (...targets: Array<[number, string]>) =>
    send({ mode: 'fixed', targets: targets.map(([flowId, nodeId]) => ({ flowId, nodeId })) });

  describe('in a flow of a resource', () => {
    const save = (nodes: ReturnType<typeof send>, flowId = 1) =>
      service.assertLinkTargets(flowsOfResource(7), flowId, nodes, canSee);

    it('accepts receivers of its own resource, of its own flow and of global flows', async () => {
      await expect(save(fixed([2, 'r-second'], [5, 'r-global']))).resolves.toBeUndefined();
      // Its own flow's receiver is part of the canvas being saved and not stored yet.
      await expect(
        save([...fixed([1, 'new-receiver']), { id: 'new-receiver', type: LINK_IN, data: { name: 'N' } }]),
      ).resolves.toBeUndefined();
    });

    it('answers 400 for a flow of another resource, and never asks about visibility', async () => {
      await expect(save(fixed([3, 'r-other']))).rejects.toBeInstanceOf(BadRequestException);
      expect(canSee).not.toHaveBeenCalled();
    });

    it('answers 400 for a target that is not a receive node, in another flow or in its own canvas', async () => {
      await expect(save(fixed([2, 'not-a-receiver']))).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        save([...fixed([1, 'plain']), { id: 'plain', type: ResourceFlowNodeType.INPUT_BUTTON, data: { label: 'x' } }]),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('answers 400 for sending by name, which only global flows can do', async () => {
      await expect(save(send({ mode: 'byName', name: 'A' }))).rejects.toBeInstanceOf(BadRequestException);
    });

    it('lets a dangling target be saved, so a deleted receiver does not block the editor', async () => {
      await expect(save(fixed([2, 'deleted-long-ago']))).resolves.toBeUndefined();
      await expect(save(fixed([99, 'nowhere']))).resolves.toBeUndefined();
    });

    it('leaves nodes that are not send nodes alone', async () => {
      await expect(save([{ id: 'x', type: ResourceFlowNodeType.PROCESSING_WAIT, data: {} }])).resolves.toBeUndefined();
      expect(graph.calls).not.toContain('locateNodes');
    });
  });

  describe('in a global flow', () => {
    const save = (nodes: ReturnType<typeof send>) => service.assertLinkTargets(GLOBAL_FLOWS, 5, nodes, canSee);

    it('accepts receivers of any resource the user can see, and by name', async () => {
      await expect(save(fixed([2, 'r-second'], [3, 'r-other'], [5, 'r-global']))).resolves.toBeUndefined();
      await expect(save(send({ mode: 'byName', name: 'A' }))).resolves.toBeUndefined();
    });

    it('answers 403 for a receiver in a resource the user cannot see', async () => {
      await expect(save(fixed([2, 'r-second'], [4, 'r-hidden']))).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('listing the receivers a flow can send to', () => {
    let flows: NamedFlowsService;
    beforeEach(() => {
      flows = new NamedFlowsService(graph, service, { record: jest.fn() } as never, new FakeFlowResourceDirectory(), {
        emit: jest.fn(),
      } as never);
    });

    it('hides the receivers of resources the user cannot see from a global flow, and names no other resource to a resource flow', async () => {
      const resources = new FakeFlowResourceDirectory();
      for (const id of [7, 8, 9]) resources.addResource(id);
      flows = new NamedFlowsService(graph, service, { record: jest.fn() } as never, resources, {
        emit: jest.fn(),
      } as never);

      const fromGlobal = await flows.listLinkReceivers(GLOBAL_FLOWS, 5, canSee);
      expect(fromGlobal.map((receiver) => receiver.nodeId).sort()).toEqual(['r-global', 'r-other', 'r-second']);

      const fromResource = await flows.listLinkReceivers(flowsOfResource(7), 1, async () => true);
      expect(fromResource.map((receiver) => receiver.nodeId).sort()).toEqual(['r-global', 'r-second']);
    });
  });
});
