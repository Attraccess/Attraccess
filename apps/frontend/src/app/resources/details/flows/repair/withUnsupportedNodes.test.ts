import { describe, expect, it } from 'vitest';
import type { FlowDocumentValidationDto, ResourceFlowNodeSchemaDto } from '@attraccess/react-query-client';
import { withUnsupportedNodes } from './withUnsupportedNodes';

const schema = (type: string, supportedByResource: boolean) =>
  ({ type, supportedByResource, supportedFlowScopes: ['resource'] }) as unknown as ResourceFlowNodeSchemaDto;
const schemas = [schema('door', false), schema('button', true)];
const validation = {
  canvas: {
    nodes: [
      { id: 'a', type: 'door', data: { name: 'Front' } },
      { id: 'b', type: 'button', data: {} },
      { id: 'c', type: 'unknown', data: {} },
      { id: 'd', type: 'door' },
    ],
    edges: [],
  },
  problems: [{ nodeId: 'd', code: 'invalid_setting' }],
} as unknown as FlowDocumentValidationDto;

describe('withUnsupportedNodes', () => {
  it('reports nodes the resource does not support, unless they have a problem already', () => {
    const { problems } = withUnsupportedNodes(validation, schemas, { kind: 'resource', resourceId: 1, flowId: 2 });
    expect(problems.slice(1)).toEqual([
      {
        nodeId: 'a',
        nodeName: 'Front',
        nodeType: 'door',
        field: null,
        expression: null,
        code: 'wrong_flow_kind',
        details: { scope: 'resource' },
      },
    ]);
  });

  it('adds nothing without node types or without a flow', () => {
    const owner = { kind: 'resource', resourceId: 1, flowId: 2 } as const;
    expect(withUnsupportedNodes(validation, undefined, owner)).toBe(validation);
    const none = { canvas: null, document: '', problems: [] };
    expect(withUnsupportedNodes(none, schemas, owner)).toBe(none);
  });
});
