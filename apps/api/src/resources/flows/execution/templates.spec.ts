import { ResourceFlowNodeType } from '@attraccess/application-models';
import { inheritTestScope } from '../../../test-utils/inherit-test-scope';
import { resetTestFixture } from './fixtures/setup.test-fixture';
import { createNode } from './fixtures/node.test-fixture';
import type { FlowExecutionTestScope } from './fixtures/flow-test-scope.test-fixture';

/** An action with a text argument, so what a template became can be read back. */
const DIM = { provider: 'fake', deviceId: 'plug', parts: ['main'], action: 'dim', arg_level: '1' };

describe('ResourceFlowsExecutorService.runFlow', () => {
  const scope = { createNode, errorShapeIndex: 0 } as FlowExecutionTestScope;

  beforeEach(() => {
    resetTestFixture(scope);
  });

  describe('arithmetic templates', () => {
    const arithmeticTemplatesScope = inheritTestScope(
      {
        get variablesService() {
          return scope.variablesService;
        },
        set variablesService(value: typeof scope.variablesService) {
          scope.variablesService = value;
        },
        get createNode() {
          return scope.createNode;
        },
        get initialNodes() {
          return scope.initialNodes;
        },
        set initialNodes(value: typeof scope.initialNodes) {
          scope.initialNodes = value;
        },
        get nodesById() {
          return scope.nodesById;
        },
        set nodesById(value: typeof scope.nodesById) {
          scope.nodesById = value;
        },
        get edgesBySourceAndHandle() {
          return scope.edgesBySourceAndHandle;
        },
        set edgesBySourceAndHandle(value: typeof scope.edgesBySourceAndHandle) {
          scope.edgesBySourceAndHandle = value;
        },
        get service() {
          return scope.service;
        },
        set service(value: typeof scope.service) {
          scope.service = value;
        },
        get fakeDevice() {
          return scope.fakeDevice;
        },
      },
      scope,
    );

    it('converts units in Set Payload using stored variables and passes the converted fields to a device', async () => {
      (arithmeticTemplatesScope.variablesService.getAll as jest.Mock).mockResolvedValue({
        resource: { scale: 1000 },
        global: {},
      });
      const inputNode = arithmeticTemplatesScope.createNode({ id: 'arithmetic-trigger' });
      const setNode = arithmeticTemplatesScope.createNode({
        id: 'arithmetic-payload',
        type: ResourceFlowNodeType.PROCESSING_SET_PAYLOAD,
        data: {
          entries: [
            { key: 'converted.energy_kwh', value: '{{divide payload.energy_wh variables.resource.scale}}' },
            { key: 'converted.fahrenheit', value: '{{add (divide (multiply payload.celsius 9) 5) 32}}' },
          ],
        },
      });
      const controlNode = arithmeticTemplatesScope.createNode({
        id: 'arithmetic-control',
        type: ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL,
        data: { ...DIM, arg_note: '{{json converted}}' },
      });
      arithmeticTemplatesScope.initialNodes = [inputNode];
      arithmeticTemplatesScope.nodesById = {
        [inputNode.id]: inputNode,
        [setNode.id]: setNode,
        [controlNode.id]: controlNode,
      };
      arithmeticTemplatesScope.edgesBySourceAndHandle[`${inputNode.id}|`] = [
        { source: inputNode.id, target: setNode.id },
      ];
      arithmeticTemplatesScope.edgesBySourceAndHandle[`${setNode.id}|`] = [
        { source: setNode.id, target: controlNode.id },
      ];

      await arithmeticTemplatesScope.service.runFlow(1, ResourceFlowNodeType.INPUT_BUTTON, {
        payload: { energy_wh: '1500', celsius: 20 },
      });

      expect(arithmeticTemplatesScope.fakeDevice.executed[0].arguments.note).toBe(
        '{"energy_kwh":"1.5","fahrenheit":"68"}',
      );
    });

    it('stores the result of an arithmetic template as a numeric variable', async () => {
      const inputNode = arithmeticTemplatesScope.createNode({ id: 'arithmetic-trigger' });
      const setNode = arithmeticTemplatesScope.createNode({
        id: 'arithmetic-variable',
        type: ResourceFlowNodeType.PROCESSING_SET_VARIABLES,
        data: {
          variables: [{ key: 'energy_kwh', value: '{{divide payload.energy_wh 1000}}', scope: 'resource' }],
        },
      });
      arithmeticTemplatesScope.initialNodes = [inputNode];
      arithmeticTemplatesScope.nodesById = { [inputNode.id]: inputNode, [setNode.id]: setNode };
      arithmeticTemplatesScope.edgesBySourceAndHandle[`${inputNode.id}|`] = [
        { source: inputNode.id, target: setNode.id },
      ];

      await arithmeticTemplatesScope.service.runFlow(1, ResourceFlowNodeType.INPUT_BUTTON, {
        payload: { energy_wh: 1500 },
      });

      expect(arithmeticTemplatesScope.variablesService.set).toHaveBeenCalledWith(
        'resource',
        { resourceId: 1, flowId: null },
        'energy_kwh',
        1.5,
        { resourceId: 1, globalFlowId: null, flowId: expect.any(Number) },
      );
    });

    it.each([0, undefined, 'not-a-number'])('stops a node with invalid arithmetic input %p', async (divisor) => {
      const inputNode = arithmeticTemplatesScope.createNode({ id: 'arithmetic-trigger' });
      const setNode = arithmeticTemplatesScope.createNode({
        id: 'arithmetic-payload',
        type: ResourceFlowNodeType.PROCESSING_SET_PAYLOAD,
        data: { entries: [{ key: 'converted', value: '{{divide payload.value payload.divisor}}' }] },
      });
      const controlNode = arithmeticTemplatesScope.createNode({
        id: 'arithmetic-control',
        type: ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL,
        data: { ...DIM, arg_note: '{{converted}}' },
      });
      arithmeticTemplatesScope.initialNodes = [inputNode];
      arithmeticTemplatesScope.nodesById = {
        [inputNode.id]: inputNode,
        [setNode.id]: setNode,
        [controlNode.id]: controlNode,
      };
      arithmeticTemplatesScope.edgesBySourceAndHandle[`${inputNode.id}|`] = [
        { source: inputNode.id, target: setNode.id },
      ];
      arithmeticTemplatesScope.edgesBySourceAndHandle[`${setNode.id}|`] = [
        { source: setNode.id, target: controlNode.id },
      ];

      await expect(
        arithmeticTemplatesScope.service.runFlow(1, ResourceFlowNodeType.INPUT_BUTTON, {
          payload: { value: 1500, divisor },
        }),
      ).rejects.toThrow('Template helper "divide"');
      expect(arithmeticTemplatesScope.fakeDevice.executed).toEqual([]);
    });
  });

  describe('variable nodes', () => {
    const variableNodesScope = inheritTestScope(
      {
        get createNode() {
          return scope.createNode;
        },
        get nodesById() {
          return scope.nodesById;
        },
        set nodesById(value: typeof scope.nodesById) {
          scope.nodesById = value;
        },
        get initialNodes() {
          return scope.initialNodes;
        },
        set initialNodes(value: typeof scope.initialNodes) {
          scope.initialNodes = value;
        },
        get edgesBySourceAndHandle() {
          return scope.edgesBySourceAndHandle;
        },
        set edgesBySourceAndHandle(value: typeof scope.edgesBySourceAndHandle) {
          scope.edgesBySourceAndHandle = value;
        },
        get service() {
          return scope.service;
        },
        set service(value: typeof scope.service) {
          scope.service = value;
        },
        get variablesService() {
          return scope.variablesService;
        },
        set variablesService(value: typeof scope.variablesService) {
          scope.variablesService = value;
        },
        get fakeDevice() {
          return scope.fakeDevice;
        },
      },
      scope,
    );

    it('PROCESSING_SET_VARIABLES renders templates and stores JSON-parsed values', async () => {
      const setNode = variableNodesScope.createNode({
        id: 'set-1',
        type: ResourceFlowNodeType.PROCESSING_SET_VARIABLES,
        resourceId: 1,
        data: {
          variables: [
            { key: 'count', value: '{{payload.n}}', scope: 'global' },
            { key: 'note', value: 'hello {{payload.who}}', scope: 'resource' },
          ],
        },
      });
      const inputNode = variableNodesScope.createNode({
        id: 'trigger-1',
        type: ResourceFlowNodeType.INPUT_BUTTON,
        resourceId: 1,
      });
      variableNodesScope.nodesById[inputNode.id] = inputNode;
      variableNodesScope.nodesById[setNode.id] = setNode;
      variableNodesScope.initialNodes = [inputNode];
      variableNodesScope.edgesBySourceAndHandle[`${inputNode.id}|`] = [{ source: inputNode.id, target: setNode.id }];
      variableNodesScope.edgesBySourceAndHandle[`${setNode.id}|`] = [];

      await variableNodesScope.service.runFlow(1, ResourceFlowNodeType.INPUT_BUTTON, {
        payload: { n: 5, who: 'world' },
      });

      expect(variableNodesScope.variablesService.set).toHaveBeenCalledTimes(2);
      expect(variableNodesScope.variablesService.set).toHaveBeenNthCalledWith(
        1,
        'global',
        { resourceId: null, flowId: null },
        'count',
        5,
        { resourceId: 1, globalFlowId: null, flowId: expect.any(Number) },
      );
      expect(variableNodesScope.variablesService.set).toHaveBeenNthCalledWith(
        2,
        'resource',
        { resourceId: 1, flowId: null },
        'note',
        'hello world',
        { resourceId: 1, globalFlowId: null, flowId: expect.any(Number) },
      );
    });

    it('serializes an object payload for a downstream device action using {{json payload}}', async () => {
      const inputNode = variableNodesScope.createNode({
        id: 'trigger-1',
        type: ResourceFlowNodeType.INPUT_BUTTON,
        resourceId: 1,
      });
      const controlNode = variableNodesScope.createNode({
        id: 'control-1',
        type: ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL,
        resourceId: 1,
        data: { ...DIM, arg_note: '{{json payload}}' },
      });
      variableNodesScope.nodesById[inputNode.id] = inputNode;
      variableNodesScope.nodesById[controlNode.id] = controlNode;
      variableNodesScope.initialNodes = [inputNode];
      variableNodesScope.edgesBySourceAndHandle[`${inputNode.id}|`] = [
        { source: inputNode.id, target: controlNode.id },
      ];
      variableNodesScope.edgesBySourceAndHandle[`${controlNode.id}|`] = [];

      await variableNodesScope.service.runFlow(1, ResourceFlowNodeType.INPUT_BUTTON, { payload: { enabled: true } });

      expect(variableNodesScope.fakeDevice.executed[0].arguments.note).toBe('{"enabled":true}');
    });

    it('PROCESSING_GET_VARIABLES writes lodash-set into payload', async () => {
      (variableNodesScope.variablesService.get as jest.Mock).mockImplementation(async (_scope, _rid, key) =>
        key === 'sessionId' ? 99 : undefined,
      );

      const inputNode = variableNodesScope.createNode({
        id: 't',
        type: ResourceFlowNodeType.INPUT_BUTTON,
        resourceId: 1,
      });
      const getNode = variableNodesScope.createNode({
        id: 'get-1',
        type: ResourceFlowNodeType.PROCESSING_GET_VARIABLES,
        resourceId: 1,
        data: {
          variables: [{ key: 'sessionId', scope: 'resource', payloadPath: 'session.id' }],
        },
      });
      variableNodesScope.nodesById[inputNode.id] = inputNode;
      variableNodesScope.nodesById[getNode.id] = getNode;
      variableNodesScope.initialNodes = [inputNode];
      variableNodesScope.edgesBySourceAndHandle[`${inputNode.id}|`] = [{ source: inputNode.id, target: getNode.id }];
      variableNodesScope.edgesBySourceAndHandle[`${getNode.id}|`] = [];

      const result = await variableNodesScope.service.runFlow(1, ResourceFlowNodeType.INPUT_BUTTON, {});

      expect(result[0]).toMatchObject({ session: { id: 99 } });
      expect(variableNodesScope.variablesService.get).toHaveBeenCalledWith(
        'resource',
        { resourceId: 1, flowId: null },
        'sessionId',
      );
    });

    it('exposes variables to Handlebars context via {{variables.flow.*}}, {{variables.resource.*}} and {{variables.global.*}}', async () => {
      (variableNodesScope.variablesService.getAll as jest.Mock).mockResolvedValue({
        flow: { step: 'two' },
        resource: { foo: 1 },
        global: { bar: 'x' },
      });

      const inputNode = variableNodesScope.createNode({
        id: 't',
        type: ResourceFlowNodeType.INPUT_BUTTON,
        resourceId: 1,
      });
      const setNode = variableNodesScope.createNode({
        id: 'set-1',
        type: ResourceFlowNodeType.PROCESSING_SET_VARIABLES,
        resourceId: 1,
        data: {
          variables: [
            {
              key: 'rendered',
              value: '{{variables.flow.step}}-{{variables.resource.foo}}-{{variables.global.bar}}',
              scope: 'resource',
            },
          ],
        },
      });
      variableNodesScope.nodesById[inputNode.id] = inputNode;
      variableNodesScope.nodesById[setNode.id] = setNode;
      variableNodesScope.initialNodes = [inputNode];
      variableNodesScope.edgesBySourceAndHandle[`${inputNode.id}|`] = [{ source: inputNode.id, target: setNode.id }];
      variableNodesScope.edgesBySourceAndHandle[`${setNode.id}|`] = [];

      await variableNodesScope.service.runFlow(1, ResourceFlowNodeType.INPUT_BUTTON, {});

      expect(variableNodesScope.variablesService.set).toHaveBeenCalledWith(
        'resource',
        { resourceId: 1, flowId: null },
        'rendered',
        'two-1-x',
        { resourceId: 1, globalFlowId: null, flowId: expect.any(Number) },
      );
    });
  });
});
