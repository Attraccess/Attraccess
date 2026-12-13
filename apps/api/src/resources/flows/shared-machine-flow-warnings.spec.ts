import { FlowEdgeRecord, FlowNodeRecord, ResourceFlowNodeType } from '@attraccess/application-models';
import type { PluginFlowNodeDefinition } from '@attraccess/plugins-backend-sdk';
import { registerPluginFlowNodes } from '../../plugin-system/flows/node-registry';
import { findFlowsWithoutSessionCountCheck as findWarnings } from './shared-machine-flow-warnings';

const pluginNode = (type: string, extra: Partial<PluginFlowNodeDefinition>) =>
  ({
    type,
    label: type,
    description: type,
    configSchema: {},
    inputs: ['input'],
    outputs: ['output'],
    execute: async () => ({ payload: {} }),
    ...extra,
  }) as PluginFlowNodeDefinition;

registerPluginFlowNodes('warnings-spec', [
  pluginNode('plugin.warnings-spec.switch', { isOutput: true }),
  pluginNode('plugin.warnings-spec.command', { getFailureBehavior: () => undefined }),
  pluginNode('plugin.warnings-spec.read', {}),
  pluginNode('plugin.warnings-spec.trigger', {
    isInput: true,
    inputs: [],
    outputs: ['output'],
    execute: undefined,
  } as Partial<PluginFlowNodeDefinition>),
]);

const node = (id: string, type: string, data: object = {}) => ({ id, type, data }) as unknown as FlowNodeRecord;
const edges = (...pairs: [string, string][]) =>
  pairs.map(([source, target]) => ({ id: `${source}-${target}`, source, target })) as unknown as FlowEdgeRecord[];

const mainFlow = { id: 4, name: 'Main flow', scope: 'resource' as const };
const findFlowsWithoutSessionCountCheck = (nodes: FlowNodeRecord[], flowEdges: FlowEdgeRecord[]) =>
  findWarnings(nodes, flowEdges, mainFlow);

const STOPPED = ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STOPPED;
const CONTROL = ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL;
const IF = ResourceFlowNodeType.PROCESSING_IF;
const afterIsZero = { path: 'activeSessions.after', comparisonOperator: '=', comparisonValue: '0' };

describe('findFlowsWithoutSessionCountCheck', () => {
  it('flags a trigger that reaches an external effect directly', () => {
    expect(findFlowsWithoutSessionCountCheck([node('t', STOPPED), node('c', CONTROL)], edges(['t', 'c']))).toEqual([
      {
        flowId: 4,
        flowName: 'Main flow',
        flowScope: 'resource',
        triggerNodeId: 't',
        triggerType: STOPPED,
        effectNodes: [{ nodeId: 'c', nodeType: CONTROL }],
      },
    ]);
  });

  it('accepts effects behind an IF node checking activeSessions', () => {
    const nodes = [node('t', STOPPED), node('i', IF, afterIsZero), node('c', CONTROL)];
    expect(findFlowsWithoutSessionCountCheck(nodes, edges(['t', 'i'], ['i', 'c']))).toEqual([]);
  });

  it('accepts a check that names activeSessions as the compared path', () => {
    const data = {
      path: 'x',
      comparisonOperator: '=',
      comparisonValueIsPath: true,
      comparisonValue: 'activeSessions.before',
    };
    const nodes = [node('t', STOPPED), node('i', IF, data), node('c', CONTROL)];
    expect(findFlowsWithoutSessionCountCheck(nodes, edges(['t', 'i'], ['i', 'c']))).toEqual([]);
  });

  it('flags effects behind an IF node that checks something else', () => {
    const nodes = [node('t', STOPPED), node('i', IF, { ...afterIsZero, path: 'user.id' }), node('c', CONTROL)];
    expect(findFlowsWithoutSessionCountCheck(nodes, edges(['t', 'i'], ['i', 'c']))).toHaveLength(1);
  });

  it('flags an effect that is also reachable around the check', () => {
    const nodes = [node('t', STOPPED), node('i', IF, afterIsZero), node('c', CONTROL)];
    expect(findFlowsWithoutSessionCountCheck(nodes, edges(['t', 'i'], ['i', 'c'], ['t', 'c']))).toHaveLength(1);
  });

  it('ignores flows without external effects and other triggers', () => {
    const nodes = [
      node('t', STOPPED),
      node('b', ResourceFlowNodeType.INPUT_BUTTON),
      node('c', CONTROL),
      node('e', ResourceFlowNodeType.OUTPUT_RESOURCE_USAGE_END_SESSION),
    ];
    expect(findFlowsWithoutSessionCountCheck(nodes, edges(['t', 'e'], ['b', 'c']))).toEqual([]);
  });

  it('terminates on cycles', () => {
    const nodes = [node('t', STOPPED), node('w', ResourceFlowNodeType.PROCESSING_WAIT), node('c', CONTROL)];
    expect(findFlowsWithoutSessionCountCheck(nodes, edges(['t', 'w'], ['w', 'c'], ['c', 'w']))).toHaveLength(1);
  });

  it.each([
    ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED,
    ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STOPPED,
    ResourceFlowNodeType.INPUT_RESOURCE_USAGE_TAKEOVER,
    ResourceFlowNodeType.INPUT_RESOURCE_USAGE_PROJECT_SWITCHED,
    ResourceFlowNodeType.INPUT_RESOURCE_USAGE_PROJECT_REASSIGNED,
  ])('flags the %s trigger', (trigger) => {
    expect(findFlowsWithoutSessionCountCheck([node('t', trigger), node('c', CONTROL)], edges(['t', 'c']))).toEqual([
      {
        flowId: 4,
        flowName: 'Main flow',
        flowScope: 'resource',
        triggerNodeId: 't',
        triggerType: trigger,
        effectNodes: [{ nodeId: 'c', nodeType: CONTROL }],
      },
    ]);
  });

  it.each([
    [CONTROL, true],
    [ResourceFlowNodeType.PROCESSING_DEVICE_READ_STATE, false],
    [ResourceFlowNodeType.PROCESSING_DEVICE_WAIT, false],
    ['plugin.warnings-spec.switch', true],
    ['plugin.warnings-spec.command', true],
    [ResourceFlowNodeType.OUTPUT_RESOURCE_USAGE_END_SESSION, false],
    [ResourceFlowNodeType.PROCESSING_SET_PAYLOAD, false],
    ['plugin.warnings-spec.read', false],
    ['plugin.warnings-spec.trigger', false],
    ['plugin.unknown.node', false],
  ])('treats %s as an external effect: %s', (type, flagged) => {
    const warnings = findFlowsWithoutSessionCountCheck([node('t', STOPPED), node('x', type)], edges(['t', 'x']));
    expect(warnings).toHaveLength(flagged ? 1 : 0);
  });

  it('accepts a project-switch flow that checks activeSessions before its effect', () => {
    const nodes = [
      node('t', ResourceFlowNodeType.INPUT_RESOURCE_USAGE_PROJECT_SWITCHED),
      node('i', IF, afterIsZero),
      node('c', CONTROL),
    ];
    expect(findFlowsWithoutSessionCountCheck(nodes, edges(['t', 'i'], ['i', 'c']))).toEqual([]);
  });

  it('warns for a plugin output node after a session trigger and accepts it behind a count check', () => {
    const plugin = 'plugin.warnings-spec.switch';
    expect(findFlowsWithoutSessionCountCheck([node('t', STOPPED), node('p', plugin)], edges(['t', 'p']))).toEqual([
      {
        flowId: 4,
        flowName: 'Main flow',
        flowScope: 'resource',
        triggerNodeId: 't',
        triggerType: STOPPED,
        effectNodes: [{ nodeId: 'p', nodeType: plugin }],
      },
    ]);
    const guarded = [node('t', STOPPED), node('i', IF, afterIsZero), node('p', plugin)];
    expect(findFlowsWithoutSessionCountCheck(guarded, edges(['t', 'i'], ['i', 'p']))).toEqual([]);
  });

  it('flags an effect placed before the check', () => {
    const nodes = [node('t', STOPPED), node('c', CONTROL), node('i', IF, afterIsZero)];
    expect(findFlowsWithoutSessionCountCheck(nodes, edges(['t', 'c'], ['c', 'i']))).toHaveLength(1);
  });

  it.each([
    ['activeSessions.before', false],
    [' activeSessions.after ', false],
    ['activeSessions.limit', true],
    ['activeSessions', true],
    ['activeSessionsX.after', true],
  ])('IF on %s still warns: %s', (path, flagged) => {
    const nodes = [node('t', STOPPED), node('i', IF, { ...afterIsZero, path }), node('c', CONTROL)];
    expect(findFlowsWithoutSessionCountCheck(nodes, edges(['t', 'i'], ['i', 'c']))).toHaveLength(flagged ? 1 : 0);
  });

  it('does not count a literal comparison value that only looks like the count path', () => {
    const data = { path: 'x', comparisonOperator: '=', comparisonValue: 'activeSessions.after' };
    const nodes = [node('t', STOPPED), node('i', IF, data), node('c', CONTROL)];
    expect(findFlowsWithoutSessionCountCheck(nodes, edges(['t', 'i'], ['i', 'c']))).toHaveLength(1);
  });
});
