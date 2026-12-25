import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { FlowNodeRecord, ResourceFlowNodeType, ResourceFlowVariableScope } from '@attraccess/application-models';
import { FLOW_TRIGGER_STORE } from '../flow-trigger-store.port';
import { ResourceFlowVariableChangedEvent } from '../events/flow-variable-changed.event';
import { ResourceFlowVariableTriggerService } from './resource-flow-variable-trigger.service';
import { ResourceFlowsExecutorService } from '../execution/resource-flows-executor.service';
import { ResourceFlowVariablesService } from './resource-flow-variables.service';

const node = (
  id: string,
  resourceId: number,
  watches: Array<{ scope: string; key: string }>,
  source: 'any' | 'exclude-self' = 'any',
) =>
  ({
    id,
    type: ResourceFlowNodeType.INPUT_VARIABLE_CHANGED,
    resourceId,
    flowId: 11,
    data: { watches, source },
  }) as unknown as FlowNodeRecord;

describe('ResourceFlowVariableTriggerService', () => {
  let triggerService: ResourceFlowVariableTriggerService;
  let nodeRepo: { findVariableTriggerNodes: jest.Mock };
  let executor: jest.Mocked<ResourceFlowsExecutorService>;
  let variables: jest.Mocked<ResourceFlowVariablesService>;

  beforeEach(async () => {
    nodeRepo = { findVariableTriggerNodes: jest.fn() };
    executor = { startFlow: jest.fn() } as never;
    variables = {
      getMany: jest.fn(async () => ({ a: 1 })),
    } as never;

    const moduleRef = await Test.createTestingModule({
      providers: [
        ResourceFlowVariableTriggerService,
        { provide: FLOW_TRIGGER_STORE, useValue: nodeRepo },
        { provide: ResourceFlowsExecutorService, useValue: executor },
        { provide: ResourceFlowVariablesService, useValue: variables },
      ],
    }).compile();

    triggerService = moduleRef.get(ResourceFlowVariableTriggerService);
  });

  it('starts flow only for nodes whose watches match the event', async () => {
    nodeRepo.findVariableTriggerNodes.mockResolvedValueOnce([
      node('match', 7, [{ scope: 'resource', key: 'a' }]),
      node('miss', 8, [{ scope: 'resource', key: 'other' }]),
    ]);

    await triggerService.handle(
      new ResourceFlowVariableChangedEvent(ResourceFlowVariableScope.RESOURCE, 7, 'a', 0, 1, new Date(), 7),
    );

    expect(executor.startFlow).toHaveBeenCalledTimes(1);
    expect((executor.startFlow.mock.calls[0][0] as FlowNodeRecord).id).toBe('match');
  });

  it('drops same-source events when source=exclude-self', async () => {
    nodeRepo.findVariableTriggerNodes.mockResolvedValueOnce([
      node('self', 7, [{ scope: 'global', key: 'k' }], 'exclude-self'),
    ]);

    await triggerService.handle(
      new ResourceFlowVariableChangedEvent(ResourceFlowVariableScope.GLOBAL, null, 'k', 0, 1, new Date(), 7),
    );

    expect(executor.startFlow).not.toHaveBeenCalled();
  });

  it('payload exposes change meta and current watched values', async () => {
    nodeRepo.findVariableTriggerNodes.mockResolvedValueOnce([node('n', 7, [{ scope: 'global', key: 'k' }])]);
    const changedAt = new Date();

    await triggerService.handle(
      new ResourceFlowVariableChangedEvent(ResourceFlowVariableScope.GLOBAL, null, 'k', 0, 9, changedAt, 8),
    );

    const [, input] = executor.startFlow.mock.calls[0];
    expect((input.payload as Record<string, unknown>).change).toEqual({
      scope: 'global',
      key: 'k',
      previousValue: 0,
      newValue: 9,
      changedAt: changedAt.toISOString(),
      sourceResourceId: 8,
    });
    expect((input.payload as Record<string, unknown>).variables).toBeDefined();
  });

  describe('global flows', () => {
    const globalNode = (
      id: string,
      flowId: number,
      watches: Array<{ scope: string; key: string }>,
      source: 'any' | 'exclude-self' = 'any',
    ) => ({ ...node(id, null as never, watches, source), flowId }) as FlowNodeRecord;

    it('fires a resource-scope watch for any resource and makes it the triggering resource', async () => {
      const global = globalNode('g', 1, [{ scope: 'resource', key: 'a' }]);
      nodeRepo.findVariableTriggerNodes.mockResolvedValueOnce([global]);

      await triggerService.handle(
        new ResourceFlowVariableChangedEvent(ResourceFlowVariableScope.RESOURCE, 42, 'a', 0, 1, new Date(), 42),
      );

      expect(executor.startFlow).toHaveBeenCalledTimes(1);
      expect(executor.startFlow.mock.calls[0][4]).toEqual({ triggeringResourceId: 42 });
      expect(variables.getMany).toHaveBeenCalledWith(
        ResourceFlowVariableScope.RESOURCE,
        { resourceId: 42, flowId: null },
        ['a'],
      );
    });

    it('fires a global-scope watch without a triggering resource', async () => {
      nodeRepo.findVariableTriggerNodes.mockResolvedValueOnce([globalNode('g', 1, [{ scope: 'global', key: 'a' }])]);

      await triggerService.handle(
        new ResourceFlowVariableChangedEvent(ResourceFlowVariableScope.GLOBAL, null, 'a', 0, 1, new Date(), null),
      );

      expect(executor.startFlow.mock.calls[0][4]).toEqual({ triggeringResourceId: null });
    });

    it('excludes changes made by the same global flow when source is exclude-self', async () => {
      nodeRepo.findVariableTriggerNodes.mockResolvedValueOnce([
        globalNode('self', 1, [{ scope: 'global', key: 'a' }], 'exclude-self'),
        globalNode('other', 2, [{ scope: 'global', key: 'a' }], 'exclude-self'),
      ]);

      await triggerService.handle(
        new ResourceFlowVariableChangedEvent(ResourceFlowVariableScope.GLOBAL, null, 'a', 0, 1, new Date(), null, 1),
      );

      expect(executor.startFlow.mock.calls.map(([n]) => (n as FlowNodeRecord).id)).toEqual(['other']);
    });
  });

  describe('with several flows watching the same variable', () => {
    const watching = (id: string) => node(id, 7, [{ scope: 'global', key: 'k' }]);
    const changed = (value = 1) =>
      new ResourceFlowVariableChangedEvent(ResourceFlowVariableScope.GLOBAL, null, 'k', 0, value, new Date(), 8);
    const started = () => executor.startFlow.mock.calls.map(([n]) => (n as FlowNodeRecord).id);
    const settle = () => new Promise((resolve) => setImmediate(resolve));
    let logged: jest.SpyInstance;
    let warned: jest.SpyInstance;

    beforeEach(() => {
      logged = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      warned = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    });
    afterEach(() => jest.restoreAllMocks());

    it('starts all of them, in the order of the lookup, while the runs of others still wait', async () => {
      const names = Array.from({ length: 12 }, (_, index) => `n${index}`);
      nodeRepo.findVariableTriggerNodes.mockResolvedValueOnce(names.map(watching));
      executor.startFlow.mockReturnValue(new Promise<never>(() => undefined));

      void triggerService.handle(changed());
      await settle();

      expect(started()).toEqual(names);
    });

    it('keeps the order of the lookup when the variables of the first flow take longer to read', async () => {
      nodeRepo.findVariableTriggerNodes.mockResolvedValueOnce([watching('a'), watching('b')]);
      variables.getMany.mockImplementationOnce(async () => {
        await settle();
        return {};
      });

      await triggerService.handle(changed());

      expect(started()).toEqual(['a', 'b']);
    });

    it('starts the runs of a later change while those of an earlier one wait', async () => {
      nodeRepo.findVariableTriggerNodes.mockResolvedValue([watching('a'), watching('b')]);
      executor.startFlow.mockReturnValue(new Promise<never>(() => undefined));

      void triggerService.handle(changed(1));
      await settle();
      void triggerService.handle(changed(2));
      await settle();

      expect(started()).toEqual(['a', 'b', 'a', 'b']);
    });

    it.each([
      ['its run fails', () => executor.startFlow.mockRejectedValueOnce(new Error('device unreachable'))],
      ['its variables cannot be read', () => variables.getMany.mockRejectedValueOnce(new Error('device unreachable'))],
    ])('goes on with the others when one cannot run because %s, and logs it', async (_why, fail) => {
      nodeRepo.findVariableTriggerNodes.mockResolvedValueOnce([watching('a'), watching('b')]);
      fail();

      await expect(triggerService.handle(changed())).resolves.toBeUndefined();

      expect(started()).toContain('b');
      expect(logged).toHaveBeenCalledTimes(1);
      expect(logged.mock.calls[0][0]).toBe('Variable trigger node a of flow 11 failed: device unreachable');
    });

    it('goes on with the others when one has invalid data', async () => {
      const invalid = { ...watching('a'), data: { watches: 'none' } } as unknown as FlowNodeRecord;
      nodeRepo.findVariableTriggerNodes.mockResolvedValueOnce([invalid, watching('b')]);
      await triggerService.handle(changed());
      expect(started()).toEqual(['b']);
      expect(warned).toHaveBeenCalledWith('Variable trigger node a of flow 11 has invalid data');
    });
  });

  it('asks for the variable triggers of the changed resource', async () => {
    nodeRepo.findVariableTriggerNodes.mockResolvedValueOnce([]);

    await triggerService.handle(
      new ResourceFlowVariableChangedEvent(ResourceFlowVariableScope.RESOURCE, 7, 'a', 0, 1, new Date(), 7),
    );

    // The store adds the enabled global flows; a resource variable narrows the own flows to that resource.
    expect(nodeRepo.findVariableTriggerNodes).toHaveBeenCalledWith(7, null);
  });

  describe('flow scope', () => {
    const inFlow = (id: string, flowId: number, watches: Array<{ scope: string; key: string }>, source = 'any') =>
      ({ ...node(id, 7, watches, source as 'any'), flowId }) as FlowNodeRecord;
    const flowChange = (flowId: number, changedByFlowId: number | null = null) =>
      new ResourceFlowVariableChangedEvent(
        ResourceFlowVariableScope.FLOW,
        null,
        'x',
        0,
        1,
        new Date(),
        7,
        null,
        flowId,
        changedByFlowId,
      );

    it('asks only for the trigger nodes of the flow the variable belongs to', async () => {
      nodeRepo.findVariableTriggerNodes.mockResolvedValueOnce([]);

      await triggerService.handle(flowChange(4));

      expect(nodeRepo.findVariableTriggerNodes).toHaveBeenCalledWith(null, 4);
    });

    it('fires a flow watch and adds the flow variables to the snapshot', async () => {
      nodeRepo.findVariableTriggerNodes.mockResolvedValueOnce([inFlow('n', 4, [{ scope: 'flow', key: 'x' }])]);

      await triggerService.handle(flowChange(4));

      expect(executor.startFlow).toHaveBeenCalledTimes(1);
      expect(variables.getMany).toHaveBeenCalledWith(ResourceFlowVariableScope.FLOW, { resourceId: null, flowId: 4 }, [
        'x',
      ]);
      const [, input] = executor.startFlow.mock.calls[0];
      expect((input.payload as { variables: object }).variables).toEqual({ flow: { a: 1 }, resource: {}, global: {} });
    });

    it('never fires a node of another flow for a flow variable, even when the store returns it', async () => {
      nodeRepo.findVariableTriggerNodes.mockResolvedValueOnce([
        inFlow('other-flow', 5, [{ scope: 'flow', key: 'x' }]),
        inFlow('own-flow', 4, [{ scope: 'flow', key: 'x' }]),
      ]);

      await triggerService.handle(flowChange(4));

      expect(executor.startFlow.mock.calls.map(([n]) => (n as FlowNodeRecord).id)).toEqual(['own-flow']);
      expect(variables.getMany).not.toHaveBeenCalledWith(
        ResourceFlowVariableScope.FLOW,
        { resourceId: null, flowId: 5 },
        ['x'],
      );
    });

    it('does not fire a watch on another scope for a flow variable of the same key', async () => {
      nodeRepo.findVariableTriggerNodes.mockResolvedValueOnce([inFlow('n', 4, [{ scope: 'resource', key: 'x' }])]);

      await triggerService.handle(flowChange(4));

      expect(executor.startFlow).not.toHaveBeenCalled();
    });

    it('treats exclude-self as "changed by this flow" for a flow variable', async () => {
      nodeRepo.findVariableTriggerNodes.mockResolvedValue([
        inFlow('self', 4, [{ scope: 'flow', key: 'x' }], 'exclude-self'),
      ]);

      await triggerService.handle(flowChange(4, 4));
      expect(executor.startFlow).not.toHaveBeenCalled();

      await triggerService.handle(flowChange(4, 5));
      await triggerService.handle(flowChange(4, null));
      expect(executor.startFlow).toHaveBeenCalledTimes(2);
    });
  });
});
