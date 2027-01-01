import { flowReferences } from './flow-references';
import type { WagoFlowNode } from './flow-nodes';

const channels = [
  { id: 'lamp', capabilities: ['output'] },
  { id: 'off', capabilities: ['output'], enabled: false },
  { id: 'sensor', capabilities: ['input'] },
];
const node = (changes: Partial<WagoFlowNode> = {}) =>
  ({
    resourceId: 1,
    flowId: 1,
    flowName: 'Main',
    channelIds: ['lamp'],
    control: true,
    action: 'set',
    ...changes,
  }) as WagoFlowNode;
const refs = (...nodes: WagoFlowNode[]) => flowReferences(nodes, channels);

describe('flow references', () => {
  it('conflicts commands of different flows, not events or commands of one flow', () => {
    expect(refs(node(), node()).map(({ conflict }) => conflict)).toEqual([false, false]);
    expect(refs(node(), node({ flowId: 2 })).map(({ conflict }) => conflict)).toEqual([true, true]);
    expect(refs(node(), node({ resourceId: null, flowId: 8 })).map(({ conflict }) => conflict)).toEqual([true, true]);
    expect(refs(node(), node({ flowId: 2, control: false })).map(({ conflict }) => conflict)).toEqual([false, false]);
  });

  it.each([
    ['a removed channel', { channelIds: ['gone'] }, true],
    ['a channel without output', { channelIds: ['sensor'] }, true],
    ['a command on a disabled channel', { channelIds: ['off'] }, true],
    ['a command without a supported operation', { action: 'explode' }, true],
    ['reading a disabled channel', { channelIds: ['off'], control: false }, false],
    ['a fitting command', {}, false],
  ])('judges %s', (_name, changes, invalid) => {
    expect(refs(node(changes))[0].invalid).toBe(invalid);
  });

  it('reports every channel of a node, and shares nothing between nodes without one', () => {
    expect(refs(node({ channelIds: ['lamp', 'sensor'] })).map(({ channelId }) => channelId)).toEqual([
      'lamp',
      'sensor',
    ]);
    expect(refs(node({ channelIds: [] }))).toEqual([]);
    expect(
      refs(node({ channelIds: [''] }), node({ channelIds: [''], flowId: 2 })).map(({ conflict }) => conflict),
    ).toEqual([false, false]);
  });
});
