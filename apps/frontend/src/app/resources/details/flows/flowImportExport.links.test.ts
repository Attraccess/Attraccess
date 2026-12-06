import { describe, expect, it } from 'vitest';
import { parseFlowImport } from './flowImportExport';

const file = (targets: Array<{ flowId: number; nodeId: string }>) => ({
  nodes: [
    { id: 'recv', type: 'link.in', position: { x: 0, y: 0 }, data: { name: 'A' } },
    { id: 'send', type: 'link.out', position: { x: 1, y: 1 }, data: { mode: 'fixed', targets } },
  ],
  edges: [],
});

describe('importing "Send to flow" targets', () => {
  it('follows a receiver inside the file to its new id and the flow it is imported into', () => {
    const { nodes } = parseFlowImport(file([{ flowId: 1, nodeId: 'recv' }]), 42);
    const receiver = nodes.find((node) => node.type === 'link.in');
    const sender = nodes.find((node) => node.type === 'link.out');

    expect(receiver?.id).not.toBe('recv');
    expect(sender?.data.targets).toEqual([{ flowId: 42, nodeId: receiver?.id }]);
  });

  it('keeps targets in other flows as they are', () => {
    const outside = { flowId: 9, nodeId: 'elsewhere' };
    const { nodes } = parseFlowImport(file([outside, { flowId: 1, nodeId: 'recv' }]), 42);

    const targets = nodes.find((node) => node.type === 'link.out')?.data.targets as Array<{ flowId: number }>;
    expect(targets[0]).toEqual(outside);
    expect(targets[1].flowId).toBe(42);
  });
});
