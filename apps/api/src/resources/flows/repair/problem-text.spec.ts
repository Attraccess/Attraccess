import { FLOW_REPAIR_PROBLEM_CODES, type FlowRepairProblem } from '@attraccess/application-models';
import { problemText } from './problem-text';

const problem = (about: Partial<FlowRepairProblem>): FlowRepairProblem => ({
  nodeId: null,
  nodeName: null,
  nodeType: null,
  field: null,
  expression: null,
  code: 'unknown_node_type',
  details: {},
  ...about,
});

describe('problemText', () => {
  it('says where the problem is, what is there and what it means', () => {
    expect(
      problemText(
        problem({
          nodeId: 'n1',
          nodeName: 'Tell',
          nodeType: 'processing.error',
          field: 'message',
          expression: '{{user.id}}',
          code: 'ambiguous_name',
          details: { name: 'user', first: null, second: '1:http' },
        }),
      ),
    ).toBe(
      '- node n1 "Tell" (processing.error), setting "message": "user" means different things, depending on the path the run took here: it can come from what started the flow or from node 1:http (written as flow ID:node ID). Use the label of the node whose value is meant, or split the paths.\n  Value: {{user.id}}',
    );
  });

  it.each([
    ['old_node_type', { replacement: 'output.device.control' }, /Use "output\.device\.control"/],
    ['old_node_type', { replacement: null }, /no longer exists\.$/],
    ['wrong_flow_kind', { scope: 'global' }, /global flows/],
    ['wrong_flow_kind', { scope: 'resource' }, /flows of a resource/],
    ['ambiguous_name', { name: '*', first: '1:a', second: '1:b' }, /^- a name means/],
    [
      'broken_connection',
      { edgeId: 'e', source: 'a', sourceHandle: null, target: 'b', targetHandle: null },
      /no output.*no input/,
    ],
    [
      'broken_connection',
      { edgeId: 'e', source: 'a', sourceHandle: 'x', target: 'b', targetHandle: 'y' },
      /a \(x\) to b \(y\)/,
    ],
    ['missing_mqtt_server', { serverId: null }, /MQTT server {2}of/],
    ['missing_companion_pc', { deviceId: 4 }, /PC 4/],
  ] as const)('%s with %j', (code, details, text) => {
    expect(problemText(problem({ code, details }))).toMatch(text);
  });

  it.each(FLOW_REPAIR_PROBLEM_CODES)('has a text for %s', (code) => {
    expect(problemText(problem({ code, details: { message: 'm' } })).length).toBeGreaterThan(2);
  });
});
