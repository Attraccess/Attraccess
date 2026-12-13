import { describe, expect, it } from 'vitest';
import { FlowRepairProblemCode, type FlowDocumentCanvasDto } from '@attraccess/react-query-client';
import { pointLinksAtFlow, withNewIds } from './importFlowDocument';

const flow = (targets: Array<{ flowId: number; nodeId: string }>) =>
  ({
    nodes: [
      { id: 'recv', type: 'link.in', position: { x: 0, y: 0 }, data: { name: 'A' } },
      { id: 'send', type: 'link.out', position: { x: 1, y: 1 }, data: { mode: 'fixed', targets } },
    ],
    edges: [{ id: 'edge', source: 'recv', target: 'send', sourceHandle: 'output', targetHandle: 'input' }],
  }) as unknown as FlowDocumentCanvasDto;
const targetsOf = (nodes: Array<{ type: string; data?: Record<string, unknown> }>) =>
  nodes.find((node) => node.type === 'link.out')?.data?.targets;

describe('pointLinksAtFlow', () => {
  it('lets a link to a receiver of the file name the flow it is imported into and keeps the others', () => {
    const outside = { flowId: 9, nodeId: 'elsewhere' };
    const text = pointLinksAtFlow(JSON.stringify(flow([{ flowId: 1, nodeId: 'recv' }, outside])), 42);
    expect(targetsOf(JSON.parse(text).nodes)).toEqual([{ flowId: 42, nodeId: 'recv' }, outside]);
  });

  it.each(['not json', '[]', '{"nodes": 1}', '{"nodes":[null,{"type":"link.out"}]}'])('passes %s on', (text) => {
    expect(pointLinksAtFlow(text, 42)).toBe(text);
  });
});

describe('withNewIds', () => {
  it('gives every node and connection a new ID and keeps what belongs together', () => {
    const problem = {
      nodeId: 'send',
      nodeName: null,
      nodeType: 'link.out',
      field: null,
      expression: null,
      code: FlowRepairProblemCode.INVALID_SETTING,
      details: {},
    };
    const { canvas, problems } = withNewIds(
      flow([{ flowId: 1, nodeId: 'recv' }]),
      [problem, { ...problem, nodeId: null }],
      42,
    );
    const [receiver, sender] = canvas.nodes;
    expect(receiver.id).not.toBe('recv');
    expect(sender.id).not.toBe('send');
    expect(targetsOf(canvas.nodes)).toEqual([{ flowId: 42, nodeId: receiver.id }]);
    expect(canvas.edges[0]).toMatchObject({ source: receiver.id, target: sender.id, sourceHandle: 'output' });
    expect(canvas.edges[0].id).not.toBe('edge');
    expect(problems.map(({ nodeId }) => nodeId)).toEqual([sender.id, null]);
  });
});
