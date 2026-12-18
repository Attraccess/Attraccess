import { describe, expect, it } from 'vitest';
import { ResourceFlowNodeType } from '@attraccess/react-query-client';
import { failureEdgeNeverFires, type FailureEdgeNeverFiresInput } from './failureEdgeNeverFires';

const failureEdge = { source: 'node-1', sourceHandle: 'failure' };

function check(overrides: Partial<FailureEdgeNeverFiresInput> & { schema: FailureEdgeNeverFiresInput['schema'] }) {
  return failureEdgeNeverFires({ nodeId: 'node-1', data: {}, edges: [failureEdge], ...overrides });
}

const coreNodes = [
  [ResourceFlowNodeType.PROCESSING_DEVICE_READ_STATE, ['output', 'unavailable', 'failure']],
  [ResourceFlowNodeType.PROCESSING_DEVICE_WAIT, ['output', 'timeout', 'failure']],
  [ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL, ['output', 'failure']],
  [ResourceFlowNodeType.OUTPUT_RESOURCE_USAGE_END_SESSION, ['output', 'failure']],
] as const;

describe.each(coreNodes)('%s', (type, outputs) => {
  // Device node schemas are dynamic: the static schema lists no properties.
  const schema = { type, outputs: [...outputs], configSchema: { dynamic: true } };

  it.each(['fail-flow', 'log-and-continue', undefined])('warns with a Failure edge and On failure %s', (behavior) => {
    expect(check({ schema, data: behavior === undefined ? {} : { failureBehavior: behavior } })).toBe(true);
  });

  it('warns when the node has no data at all', () => {
    expect(check({ schema, data: undefined })).toBe(true);
  });

  it('does not warn when On failure uses the failure output', () => {
    expect(check({ schema, data: { failureBehavior: 'failure-output' } })).toBe(false);
  });

  it('does not warn without an edge on the failure handle, whatever the other handles carry', () => {
    const edges = outputs
      .filter((handle) => handle !== 'failure')
      .map((handle) => ({ source: 'node-1', sourceHandle: handle }));
    expect(check({ schema, edges })).toBe(false);
  });

  it('does not warn about edges without a source handle', () => {
    expect(check({ schema, edges: [{ source: 'node-1', sourceHandle: null }, { source: 'node-1' }] })).toBe(false);
  });

  it("does not warn about another node's Failure edge", () => {
    expect(check({ schema, edges: [{ source: 'node-2', sourceHandle: 'failure' }] })).toBe(false);
  });
});

it('does not warn on nodes without a failure output', () => {
  const schema = { type: ResourceFlowNodeType.PROCESSING_WAIT, outputs: ['output'], configSchema: {} };
  expect(check({ schema, edges: [failureEdge] })).toBe(false);
});

describe('plugin nodes', () => {
  const pluginSchema = (properties?: Record<string, unknown>, dynamic?: boolean) => ({
    type: 'plugin.fake.command',
    outputs: ['output', 'failure'],
    configSchema: { ...(properties && { properties }), ...(dynamic && { dynamic }) },
  });

  it('behave like core nodes when they declare a failureBehavior property', () => {
    const schema = pluginSchema({ failureBehavior: { type: 'string' }, command: { type: 'string' } });
    expect(check({ schema, data: { command: 'on' } })).toBe(true);
    expect(check({ schema, data: { failureBehavior: 'fail-flow' } })).toBe(true);
    expect(check({ schema, data: { failureBehavior: 'failure-output' } })).toBe(false);
    expect(check({ schema, edges: [{ source: 'node-1', sourceHandle: 'output' }] })).toBe(false);
  });

  it('use the failureBehavior key in their data when the schema is dynamic', () => {
    const schema = pluginSchema(undefined, true);
    expect(check({ schema, data: { failureBehavior: 'log-and-continue' } })).toBe(true);
    expect(check({ schema, data: { failureBehavior: 'failure-output' } })).toBe(false);
    expect(check({ schema, data: {} })).toBe(false);
  });

  it('warn with a declared property even without data', () => {
    expect(check({ schema: pluginSchema({ failureBehavior: { type: 'string' } }), data: undefined })).toBe(true);
  });

  it('never warn when their failureBehavior property does not offer the failure output', () => {
    const schema = pluginSchema({ failureBehavior: { type: 'string', enum: ['abort', 'ignore'] } });
    expect(check({ schema, data: { failureBehavior: 'abort' } })).toBe(false);
    expect(check({ schema: pluginSchema({ failureBehavior: { enum: ['fail-flow', 'failure-output'] } }) })).toBe(true);
  });

  it('never warn without a failure output, even with a failureBehavior property', () => {
    const schema = { ...pluginSchema({ failureBehavior: { type: 'string' } }), outputs: ['output'] };
    expect(check({ schema, data: { failureBehavior: 'fail-flow' } })).toBe(false);
  });

  it('never warn without a failureBehavior property, as their behaviour is unknown', () => {
    expect(check({ schema: pluginSchema({ command: { type: 'string' } }), data: { command: 'on' } })).toBe(false);
    expect(check({ schema: pluginSchema(), data: undefined })).toBe(false);
  });
});
