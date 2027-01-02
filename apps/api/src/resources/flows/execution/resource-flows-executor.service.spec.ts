import { FlowNodeRecord, ResourceFlowNodeType, ResourceType } from '@attraccess/application-models';
import { registerPluginFlowNodes } from '../../../plugin-system/flows/node-registry';
import { ExternalEffectFailureError } from '../errors/external-effect-failure.error';
import { settleFlowBranches } from './flow-execution-engine';
import { NodeProcessingResult } from '../node-executors';
import { resetTestFixture } from './fixtures/setup.test-fixture';
import { createNode } from './fixtures/node.test-fixture';
import type { FlowExecutionTestScope } from './fixtures/flow-test-scope.test-fixture';
export type ResourceFlowsExecutorServiceRunFlowTestScope = FlowExecutionTestScope;
export type ResourceFlowsExecutorServiceMqttTestScope = FlowExecutionTestScope;
// Minimal edge shape for our mocks
// Helper to create a node

describe('ResourceFlowsExecutorService.runFlow', () => {
  const scope = { createNode, errorShapeIndex: 0 } as FlowExecutionTestScope;

  beforeEach(() => {
    resetTestFixture(scope);
  });

  it('allows flow buttons only for the active session owner and rejects missing buttons', async () => {
    const start = jest
      .spyOn(scope.service as never as { startFlow: (...args: unknown[]) => Promise<void> }, 'startFlow')
      .mockResolvedValue(undefined);
    scope.resourceUsageService.getActiveSessionsForResource = jest.fn().mockResolvedValue([
      { id: 70, userId: 7 },
      { id: 90, userId: 9 },
    ]);
    await expect(scope.service.pressButton(1, 'button', 0)).rejects.toThrow('not allowed');
    await expect(scope.service.pressButton(1, 'button', 8)).rejects.toThrow('not allowed');
    await expect(scope.service.pressButton(1, 'button', 7)).rejects.toThrow('UNKNOWN_BUTTON_ID');
    const button = scope.createNode({ id: 'button' });
    scope.initialNodes = [button];
    // Any active session owner may press; the pressing owner's session is the triggering one.
    await scope.service.pressButton(1, 'button', 7);
    expect(start).toHaveBeenLastCalledWith(button, { payload: { usageId: 70 } }, undefined, new Map(), {
      actorUserId: 7,
    });
    await scope.service.pressButton(1, 'button', 9);
    expect(start).toHaveBeenLastCalledWith(button, { payload: { usageId: 90 } }, undefined, new Map(), {
      actorUserId: 9,
    });
  });

  it.each([
    [ResourceFlowNodeType.INPUT_RESOURCE_DOOR_UNLOCKED, true],
    [ResourceFlowNodeType.INPUT_RESOURCE_DOOR_UNLATCHED, true],
    [ResourceFlowNodeType.INPUT_RESOURCE_DOOR_LOCKED, false],
    [ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED, false],
  ])('knows whether %s opens a door, which is never restored', async (type, opensDoor) => {
    const service = scope.service as never as {
      runFlow: (...args: unknown[]) => Promise<object[]>;
      triggerResourceUsageNode: (resourceId: number, type: ResourceFlowNodeType, data: object) => Promise<void>;
    };
    const run = jest.spyOn(service, 'runFlow').mockResolvedValue([]);
    await service.triggerResourceUsageNode(1, type, {});
    expect(run).toHaveBeenCalledWith(1, type, {}, undefined, { opensDoor });
  });

  it.each([
    [new Error(''), 'Error'],
    ['failure text', 'failure text'],
    ['', 'Unknown error'],
    [{ message: 'remote error' }, 'remote error'],
    [{ message: '' }, 'Unknown error'],
    [null, 'null'],
    [{}, 'Unknown error'],
    [undefined, 'Unknown error'],
    [42, '42'],
  ])('records useful descriptions for plugin errors: %#', async (error, message) => {
    const type = `plugin.error-shape.${scope.errorShapeIndex++}`;
    registerPluginFlowNodes('error-shape', [
      {
        type,
        label: 'Error shape',
        configSchema: {},
        inputs: ['input'],
        outputs: ['output'],
        execute: async () => {
          throw error;
        },
      },
    ]);
    const input = scope.createNode({ id: 'input', type: ResourceFlowNodeType.INPUT_BUTTON });
    const output = scope.createNode({ id: 'output', type: type as ResourceFlowNodeType });
    scope.initialNodes = [input];
    scope.nodesById = { input, output };
    scope.edgesBySourceAndHandle['input|'] = [{ source: 'input', target: 'output' }];
    scope.flowLogs.keepAlive({ resourceId: 1 });
    await scope.service.runFlow(1, ResourceFlowNodeType.INPUT_BUTTON, {}).catch(() => undefined);
    const failure = scope.flowLogs
      .getLogs({ resourceId: 1 })
      .logs.find((log) => log.nodeId === 'output' && log.type === 'node.processing.failed');
    expect(JSON.parse(failure?.payload ?? '{}')).toMatchObject({ error: message, failureKind: 'node-failure' });
  });

  it('preserves an external-effect failure when another branch rejects first', async () => {
    const externalFailure = new ExternalEffectFailureError('controller rejected', new Error('offline'));
    let rejectExternal!: (error: Error) => void;
    const laterExternalFailure = new Promise<never>((_resolve, reject) => {
      rejectExternal = reject;
    });
    const ordinaryFailure = Promise.reject(new Error('ordinary node failure'));

    const settled = settleFlowBranches([
      ordinaryFailure as Promise<NodeProcessingResult[]>,
      laterExternalFailure as Promise<NodeProcessingResult[]>,
    ]);
    await Promise.resolve();
    rejectExternal(externalFailure);

    await expect(settled).rejects.toBe(externalFailure);
  });

  it('records the same execution identity on operating transitions and flow logs', async () => {
    const inputNode = scope.createNode({ id: 'operating-input', type: ResourceFlowNodeType.INPUT_BUTTON });
    const operatingNode = scope.createNode({
      id: 'operating-node',
      type: ResourceFlowNodeType.OUTPUT_RESOURCE_ACTIVITY_OPERATING,
    });
    scope.initialNodes = [inputNode];
    scope.nodesById = { [inputNode.id]: inputNode, [operatingNode.id]: operatingNode };
    scope.edgesBySourceAndHandle = {
      [`${inputNode.id}|`]: [{ source: inputNode.id, target: operatingNode.id }],
    };
    scope.flowLogs.keepAlive({ resourceId: 1 });

    await scope.service.runFlow(1, ResourceFlowNodeType.INPUT_BUTTON, {});

    const flowStart = scope.flowLogs.getLogs({ resourceId: 1 }).logs.find((log) => log.type === 'flow.start');
    expect(flowStart.flowRunId).toEqual(expect.any(String));
    expect(scope.operatingIntervals.transition).toHaveBeenCalledWith(1, 'operating', {
      flowNodeId: 'operating-node',
      flowRunId: flowStart.flowRunId,
    });
  });

  it('routes a metering start and collection branch to the reply channel of its operation', async () => {
    const start = scope.createNode({
      id: 'start',
      type: ResourceFlowNodeType.INPUT_METERING_START,
      data: { meterId: 1 },
    });
    const ready = scope.createNode({
      id: 'ready',
      type: ResourceFlowNodeType.OUTPUT_METERING_READY,
      data: { meterId: 1, source: 'shelly' },
    });
    const collect = scope.createNode({
      id: 'collect',
      type: ResourceFlowNodeType.INPUT_METERING_COLLECT,
      data: { meterId: 1 },
    });
    const report = scope.createNode({
      id: 'report',
      type: ResourceFlowNodeType.OUTPUT_METERING_REPORT,
      data: { meterId: 1, value: '{{scaleDecimal reading.wh "1/1000"}}' },
    });
    scope.nodesById = { start, ready, collect, report };
    scope.edgesBySourceAndHandle = {
      'start|': [{ source: 'start', target: 'ready' }],
      'collect|': [{ source: 'collect', target: 'report' }],
    };
    const complete = jest.fn().mockResolvedValue(undefined);

    scope.initialNodes = [start];
    await scope.service.runFlow(1, ResourceFlowNodeType.INPUT_METERING_START, {}, undefined, {
      metering: { meterId: 1, operationId: 'op-1', kind: 'start', complete },
    });
    expect(complete).toHaveBeenLastCalledWith({ kind: 'ready', baseline: undefined, source: 'shelly' });

    scope.initialNodes = [collect];
    await scope.service.runFlow(1, ResourceFlowNodeType.INPUT_METERING_COLLECT, { reading: { wh: 1500 } }, undefined, {
      metering: { meterId: 1, operationId: 'op-2', kind: 'final', complete },
    });
    expect(complete).toHaveBeenLastCalledWith({
      kind: 'reading',
      mode: 'total',
      value: '1.5',
      observedAt: undefined,
      source: undefined,
    });
  });

  it('carries lifecycle staging identity through downstream flow nodes', async () => {
    const inputNode = scope.createNode({
      id: 'lifecycle-input',
      type: ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED,
    });
    const operatingNode = scope.createNode({
      id: 'operating-node',
      type: ResourceFlowNodeType.OUTPUT_RESOURCE_ACTIVITY_OPERATING,
    });
    const billingNode = scope.createNode({
      id: 'billing-node',
      type: ResourceFlowNodeType.OUTPUT_RESOURCE_BILLING_SET_ADDITIONAL_ITEMS,
      data: { name: 'Energy', description: 'Meter', unitPrice: 5, quantity: 2 },
    });
    scope.initialNodes = [inputNode];
    scope.nodesById = { [inputNode.id]: inputNode, [operatingNode.id]: operatingNode, [billingNode.id]: billingNode };
    scope.edgesBySourceAndHandle = {
      [`${inputNode.id}|`]: [{ source: inputNode.id, target: operatingNode.id }],
      [`${operatingNode.id}|`]: [{ source: operatingNode.id, target: billingNode.id }],
    };

    await scope.service.runFlow(1, ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED, { id: 12 }, undefined, {
      lifecycleAttemptId: 'lifecycle-attempt',
    });

    expect(scope.resourceUsageService.stageLifecycleBillingItem).toHaveBeenCalledWith('lifecycle-attempt', 1, 12, {
      name: 'Energy',
      description: 'Meter',
      unitPrice: 5,
      quantity: 2,
      externalReference: null,
    });
  });

  it('returns empty array when no trigger nodes are found', async () => {
    const result = await scope.service.runFlow(1, ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED, {
      any: 'data',
    });
    expect(result).toEqual([]);
    expect(scope.flowStore.findTriggerNodesForResource).toHaveBeenCalledWith(
      1,
      ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED,
      undefined,
    );
  });

  it('starts every matching plugin trigger while isolating matcher failures', async () => {
    registerPluginFlowNodes('executor-test', [
      {
        type: 'plugin.executor-test.trigger',
        label: 'Executor test trigger',
        configSchema: {},
        inputs: [],
        outputs: ['output'],
        isInput: true,
      },
    ]);
    scope.initialNodes = [
      scope.createNode({
        id: 'matching',
        type: 'plugin.executor-test.trigger' as ResourceFlowNodeType,
        resourceId: 1,
        data: { match: true },
      }),
      scope.createNode({
        id: 'throws',
        type: 'plugin.executor-test.trigger' as ResourceFlowNodeType,
        resourceId: 2,
        data: { throws: true },
      }),
      scope.createNode({
        id: 'skipped',
        type: 'plugin.executor-test.trigger' as ResourceFlowNodeType,
        resourceId: 3,
        data: { match: false },
      }),
    ];

    await scope.service.triggerPluginFlows(
      'executor-test',
      'plugin.executor-test.trigger',
      (config) => {
        if (config.throws) throw new Error('bad config');
        return config.match === true;
      },
      { source: 'plugin' },
    );

    expect(scope.flowStore.findOutgoingEdges).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'matching' }),
      'output',
      undefined,
    );
    expect(scope.flowStore.findOutgoingEdges).not.toHaveBeenCalledWith(
      expect.objectContaining({ id: 'throws' }),
      'output',
      undefined,
    );
  });

  it('pages plugin trigger nodes and limits concurrent flow runs', async () => {
    registerPluginFlowNodes('pagination-test', [
      {
        type: 'plugin.pagination-test.trigger',
        label: 'Pagination test trigger',
        configSchema: {},
        inputs: [],
        outputs: ['output'],
        isInput: true,
      },
    ]);
    scope.initialNodes = Array.from({ length: 101 }, (_, index) =>
      scope.createNode({
        id: `node-${String(index).padStart(3, '0')}`,
        type: 'plugin.pagination-test.trigger' as ResourceFlowNodeType,
      }),
    );

    let inFlight = 0;
    let maxInFlight = 0;
    jest.spyOn(scope.service, 'startFlow').mockImplementation(async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      inFlight--;
      return [];
    });

    await scope.service.triggerPluginFlows('pagination-test', 'plugin.pagination-test.trigger', () => true, {});

    // One lookup per page with a plain limit.
    const type = 'plugin.pagination-test.trigger';
    expect(scope.flowStore.findPluginTriggerPage).toHaveBeenCalledTimes(2);
    expect(scope.flowStore.findPluginTriggerPage).toHaveBeenNthCalledWith(1, type, undefined, 100);
    expect(scope.flowStore.findPluginTriggerPage).toHaveBeenNthCalledWith(2, type, 'node-099', 100);
    expect(scope.flowStore.findTriggerNodes).not.toHaveBeenCalled();
    expect(maxInFlight).toBeLessThanOrEqual(10);
    expect(scope.service.startFlow).toHaveBeenCalledTimes(101);
  });

  it('evaluates concurrent plugin triggers in order without waiting for earlier flow runs', async () => {
    registerPluginFlowNodes('ordering-test', [
      {
        type: 'plugin.ordering-test.trigger',
        label: 'Ordering test trigger',
        configSchema: {},
        inputs: [],
        outputs: ['output'],
        isInput: true,
      },
    ]);
    const node = scope.createNode({ id: 'trigger', type: 'plugin.ordering-test.trigger' as ResourceFlowNodeType });
    let resolveFirstLookup!: (nodes: FlowNodeRecord[]) => void;
    const firstLookup = new Promise<FlowNodeRecord[]>((resolve) => {
      resolveFirstLookup = resolve;
    });
    const findPage = scope.flowStore.findPluginTriggerPage;
    findPage.mockImplementationOnce(() => firstLookup).mockResolvedValue([node]);
    let releaseFirstFlow!: () => void;
    const firstFlow = new Promise<NodeProcessingResult[]>((resolve) => {
      releaseFirstFlow = () => resolve([]);
    });
    jest
      .spyOn(scope.service, 'startFlow')
      .mockImplementationOnce(() => firstFlow)
      .mockResolvedValueOnce([]);
    const matched: string[] = [];

    const first = scope.service.triggerPluginFlows(
      'ordering-test',
      'plugin.ordering-test.trigger',
      () => {
        matched.push('first');
        return true;
      },
      {},
    );
    const second = scope.service.triggerPluginFlows(
      'ordering-test',
      'plugin.ordering-test.trigger',
      () => {
        matched.push('second');
        return true;
      },
      {},
    );

    await Promise.resolve();
    expect(findPage).toHaveBeenCalledTimes(1);
    resolveFirstLookup([node]);
    await new Promise((resolve) => setImmediate(resolve));

    expect(matched).toEqual(['first', 'second']);
    expect(scope.service.startFlow).toHaveBeenCalledTimes(2);
    releaseFirstFlow();
    await Promise.all([first, second]);
  });

  it('rejects a plugin attempting to trigger a node owned by another plugin', async () => {
    registerPluginFlowNodes('owner-plugin', [
      {
        type: 'plugin.owner-test.trigger',
        label: 'Owner test trigger',
        configSchema: {},
        inputs: [],
        outputs: ['output'],
        isInput: true,
      },
    ]);

    await expect(
      scope.service.triggerPluginFlows('other-plugin', 'plugin.owner-test.trigger', () => true, {}),
    ).rejects.toThrow(/not a registered trigger node/);
  });

  it('rejects a plugin trigger type that collides with a built-in flow node', async () => {
    registerPluginFlowNodes('colliding-plugin', [
      {
        type: ResourceFlowNodeType.INPUT_BUTTON,
        label: 'Colliding trigger',
        configSchema: {},
        inputs: [],
        outputs: ['output'],
        isInput: true,
      },
    ]);

    await expect(
      scope.service.triggerPluginFlows('colliding-plugin', ResourceFlowNodeType.INPUT_BUTTON, () => true, {}),
    ).rejects.toThrow(/not a registered trigger node/);
  });

  it('continues starting matching plugin flows after a flow fails', async () => {
    registerPluginFlowNodes('failure-test', [
      {
        type: 'plugin.failure-test.trigger',
        label: 'Failure test trigger',
        configSchema: {},
        inputs: [],
        outputs: ['output'],
        isInput: true,
      },
    ]);
    scope.initialNodes = [
      scope.createNode({ id: 'first', type: 'plugin.failure-test.trigger' as ResourceFlowNodeType }),
      scope.createNode({ id: 'second', type: 'plugin.failure-test.trigger' as ResourceFlowNodeType }),
    ];
    jest.spyOn(scope.service, 'startFlow').mockRejectedValueOnce(new Error('flow failed')).mockResolvedValueOnce([]);

    await scope.service.triggerPluginFlows('failure-test', 'plugin.failure-test.trigger', () => true, {});

    expect(scope.service.startFlow).toHaveBeenCalledTimes(2);
  });

  it('returns initial data when a single input node has no outgoing edges (terminal)', async () => {
    const inputNode = scope.createNode({
      id: 'in-1',
      type: ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED,
      resourceId: 1,
    });
    scope.nodesById[inputNode.id] = inputNode;
    scope.initialNodes = [inputNode];

    scope.edgesBySourceAndHandle[`${inputNode.id}|`] = [];

    const initialData = { a: 1 };
    const result = await scope.service.runFlow(1, ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED, initialData);
    expect(result).toEqual([
      {
        ...initialData,
        resource: { id: 1, name: 'Resource 1', type: ResourceType.Machine, metadata: { zone: 'A' } },
      },
    ]);
  });

  it('handles a simple linear path and returns the last node payload', async () => {
    const inputNode = scope.createNode({ id: 'in-1', type: ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED });
    const billingNode = scope.createNode({
      id: 'out-billing-1',
      type: ResourceFlowNodeType.OUTPUT_RESOURCE_BILLING_SET_ADDITIONAL_ITEMS,
      data: {
        name: 'kWh',
        description: 'Energy',
        externalReference: 'power',
        unitPrice: 1,
        quantity: 2,
      },
    });
    scope.nodesById[inputNode.id] = inputNode;
    scope.nodesById[billingNode.id] = billingNode;
    scope.initialNodes = [inputNode];

    // Edge: input -> billing (no handle: the default output)
    scope.edgesBySourceAndHandle[`${inputNode.id}|`] = [{ source: inputNode.id, target: billingNode.id }];
    // Billing is terminal
    scope.edgesBySourceAndHandle[`${billingNode.id}|`] = [];

    const initialData = {};

    const result = await scope.service.runFlow(1, ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED, initialData);
    expect(result).toEqual([
      {
        name: 'kWh',
        description: 'Energy',
        externalReference: 'power',
        unitPrice: 1,
        quantity: 2,
        resource: { id: 1, name: 'Resource 1', type: ResourceType.Machine, metadata: { zone: 'A' } },
      },
    ]);
  });

  it('uses resource metadata in the templated arguments of a device action', async () => {
    const inputNode = scope.createNode({ id: 'in-1', type: ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED });
    const controlNode = scope.createNode({
      id: 'control-1',
      type: ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL,
      data: {
        provider: 'fake',
        deviceId: 'plug',
        parts: ['main'],
        action: 'dim',
        arg_level: '{{resource.metadata.level}}',
        arg_note: 'zone/{{resource.metadata.zone}}/state',
      },
    });

    scope.nodesById[inputNode.id] = inputNode;
    scope.nodesById[controlNode.id] = controlNode;
    scope.initialNodes = [inputNode];

    scope.edgesBySourceAndHandle[`${inputNode.id}|`] = [{ source: inputNode.id, target: controlNode.id }];
    scope.edgesBySourceAndHandle[`${controlNode.id}|`] = [];

    scope.flowStore.findResource.mockResolvedValueOnce({
      id: 1,
      name: 'Resource 1',
      type: ResourceType.Machine,
      metadata: { zone: 'abc123', level: 20 },
    });

    await scope.service.runFlow(1, ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED, {});

    expect(scope.fakeDevice.executed).toMatchObject([
      { action: 'dim', arguments: { level: 20, note: 'zone/abc123/state' } },
    ]);
  });

  it('evaluates IF nodes using resource metadata in payload', async () => {
    const inputNode = scope.createNode({ id: 'in-1', type: ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED });
    const ifNode = scope.createNode({
      id: 'if-1',
      type: ResourceFlowNodeType.PROCESSING_IF,
      data: {
        path: 'resource.metadata.zone',
        comparisonOperator: '=',
        comparisonValue: 'B',
        comparisonValueIsPath: false,
      },
    });
    const billingNode = scope.createNode({
      id: 'out-billing-1',
      type: ResourceFlowNodeType.OUTPUT_RESOURCE_BILLING_SET_ADDITIONAL_ITEMS,
      data: {
        name: 'zone-fee',
        description: 'Zone specific',
        externalReference: 'zone',
        unitPrice: 3,
        quantity: 1,
      },
    });

    [inputNode, ifNode, billingNode].forEach((n) => (scope.nodesById[n.id] = n));
    scope.initialNodes = [inputNode];

    scope.edgesBySourceAndHandle[`${inputNode.id}|`] = [{ source: inputNode.id, target: ifNode.id }];
    scope.edgesBySourceAndHandle[`${ifNode.id}|output-true`] = [
      { source: ifNode.id, target: billingNode.id, sourceHandle: 'output-true' },
    ];
    scope.edgesBySourceAndHandle[`${billingNode.id}|`] = [];

    scope.flowStore.findResource.mockResolvedValueOnce({
      id: 1,
      name: 'Resource 1',
      type: ResourceType.Machine,
      metadata: { zone: 'B' },
    });

    const result = await scope.service.runFlow(1, ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED, {});

    expect(result).toEqual([
      {
        name: 'zone-fee',
        description: 'Zone specific',
        externalReference: 'zone',
        unitPrice: 3,
        quantity: 1,
        resource: { id: 1, name: 'Resource 1', type: ResourceType.Machine, metadata: { zone: 'B' } },
      },
    ]);
  });

  it('fan-outs when a node has multiple outgoing edges with the same handle and returns all leaf results', async () => {
    const inputNode = scope.createNode({ id: 'in-1', type: ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED });
    const ifNode = scope.createNode({
      id: 'if-1',
      type: ResourceFlowNodeType.PROCESSING_IF,
      data: {
        path: 'flag',
        comparisonOperator: '=',
        comparisonValue: 'yes',
        comparisonValueIsPath: false,
      },
    });
    const billingNodeA = scope.createNode({
      id: 'out-a',
      type: ResourceFlowNodeType.OUTPUT_RESOURCE_BILLING_SET_ADDITIONAL_ITEMS,
      data: {
        name: 'session-fee',
        description: 'Flat',
        externalReference: 'flat',
        unitPrice: 1,
        quantity: 1,
      },
    });
    const billingNodeB = scope.createNode({
      id: 'out-b',
      type: ResourceFlowNodeType.OUTPUT_RESOURCE_BILLING_SET_ADDITIONAL_ITEMS,
      data: {
        name: 'session-fee',
        description: 'Flat',
        externalReference: 'flat',
        unitPrice: 1,
        quantity: 1,
      },
    });

    [inputNode, ifNode, billingNodeA, billingNodeB].forEach((n) => (scope.nodesById[n.id] = n));
    scope.initialNodes = [inputNode];

    // input -> if (no handle: the default output)
    scope.edgesBySourceAndHandle[`${inputNode.id}|`] = [{ source: inputNode.id, target: ifNode.id }];
    // if -> two billing nodes on the same handle 'output-true'
    scope.edgesBySourceAndHandle[`${ifNode.id}|output-true`] = [
      { source: ifNode.id, target: billingNodeA.id, sourceHandle: 'output-true' },
      { source: ifNode.id, target: billingNodeB.id, sourceHandle: 'output-true' },
    ];
    // Both billing nodes are terminals
    scope.edgesBySourceAndHandle[`${billingNodeA.id}|`] = [];
    scope.edgesBySourceAndHandle[`${billingNodeB.id}|`] = [];

    const initialData = {
      flag: 'yes',
    };

    const result = await scope.service.runFlow(1, ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED, initialData);
    // Both leaves return the same additional item in this setup
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({
      name: 'session-fee',
      description: 'Flat',
      externalReference: 'flat',
      unitPrice: 1,
      quantity: 1,
      resource: { id: 1, name: 'Resource 1', type: ResourceType.Machine, metadata: { zone: 'A' } },
    });
    expect(result[1]).toEqual({
      name: 'session-fee',
      description: 'Flat',
      externalReference: 'flat',
      unitPrice: 1,
      quantity: 1,
      resource: { id: 1, name: 'Resource 1', type: ResourceType.Machine, metadata: { zone: 'A' } },
    });
  });

  it('routes an external-effect failure through its failure output', async () => {
    const inputNode = scope.createNode({ id: 'in-1', type: ResourceFlowNodeType.INPUT_BUTTON });
    const controlNode = scope.createNode({
      id: 'control-1',
      type: ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL,
      data: { provider: 'fake', deviceId: 'plug', parts: ['main'], action: 'on', failureBehavior: 'failure-output' },
    });
    const failureNode = scope.createNode({
      id: 'failure-1',
      type: ResourceFlowNodeType.PROCESSING_SET_PAYLOAD,
      data: { entries: [] },
    });
    [inputNode, controlNode, failureNode].forEach((node) => (scope.nodesById[node.id] = node));
    scope.initialNodes = [inputNode];
    scope.edgesBySourceAndHandle[`${inputNode.id}|`] = [{ source: inputNode.id, target: controlNode.id }];
    scope.edgesBySourceAndHandle[`${controlNode.id}|failure`] = [
      { source: controlNode.id, target: failureNode.id, sourceHandle: 'failure' },
    ];
    scope.edgesBySourceAndHandle[`${failureNode.id}|`] = [];
    scope.fakeDevice.answer = async () => ({ outcome: 'unreachable', reason: 'offline' });
    scope.flowLogs.keepAlive({ resourceId: 1 });

    const result = await scope.service.runFlow(1, ResourceFlowNodeType.INPUT_BUTTON, { requestId: 'abc' });

    expect(result).toEqual([
      expect.objectContaining({
        requestId: 'abc',
        flowError: { kind: 'transport-dispatch', message: '"Laser plug" could not be reached: offline' },
      }),
    ]);
    expect(
      JSON.parse(
        scope.flowLogs.getLogs({ resourceId: 1 }).logs.find((log) => log.type === 'node.processing.failed')?.payload ??
          '',
      ),
    ).toEqual(expect.objectContaining({ failureKind: 'transport-dispatch', failureBehavior: 'failure-output' }));
  });

  it('routes a logged external-effect failure through its normal output', async () => {
    const inputNode = scope.createNode({ id: 'in-1', type: ResourceFlowNodeType.INPUT_BUTTON });
    const controlNode = scope.createNode({
      id: 'control-1',
      type: ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL,
      data: { provider: 'fake', deviceId: 'plug', parts: ['main'], action: 'on', failureBehavior: 'log-and-continue' },
    });
    const continuationNode = scope.createNode({
      id: 'continuation-1',
      type: ResourceFlowNodeType.PROCESSING_SET_PAYLOAD,
      data: { entries: [] },
    });
    [inputNode, controlNode, continuationNode].forEach((node) => (scope.nodesById[node.id] = node));
    scope.initialNodes = [inputNode];
    scope.edgesBySourceAndHandle[`${inputNode.id}|`] = [{ source: inputNode.id, target: controlNode.id }];
    scope.edgesBySourceAndHandle[`${controlNode.id}|output`] = [
      { source: controlNode.id, target: continuationNode.id, sourceHandle: 'output' },
    ];
    scope.edgesBySourceAndHandle[`${controlNode.id}|failure`] = [];
    scope.edgesBySourceAndHandle[`${continuationNode.id}|`] = [];
    scope.fakeDevice.answer = async () => ({ outcome: 'unreachable', reason: 'offline' });
    scope.flowLogs.keepAlive({ resourceId: 1 });

    const results = await scope.service.runFlow(1, ResourceFlowNodeType.INPUT_BUTTON, { requestId: 'abc' });

    expect(results).toEqual([expect.objectContaining({ requestId: 'abc' })]);
    expect(scope.flowLogs.getLogs({ resourceId: 1 }).logs).toContainEqual(
      expect.objectContaining({ nodeId: continuationNode.id, type: 'node.processing.completed' }),
    );
  });
});
