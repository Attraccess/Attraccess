import { fromGraph, toGraph, type SimpleFlowConfig, type SimpleFlowGraph } from '@attraccess/application-models';
import { fitsSimpleFlow } from './frozen-simple-flow-matcher';

// The migration keeps its own copy of the wizard matcher. When it was written, both agreed on every graph below; a
// later change of the shared module may make them differ, and then only the shared module's tests change.

let next = 0;
const build = (config: SimpleFlowConfig, existing?: SimpleFlowGraph) =>
  toGraph(config, existing, { newId: () => `id-${++next}` });
const plug = (over: Partial<SimpleFlowConfig['devices'][number]> = {}) => ({
  provider: 'custom',
  deviceId: 'plug-1',
  part: 'main',
  start: { action: 'on', args: {} },
  end: { action: 'off', args: {} },
  ...over,
});
const wago = plug({
  provider: 'wago',
  deviceId: 'cc100',
  part: 'relay-1',
  start: { action: 'set', args: { value: true } },
  end: { action: 'set', args: { value: false } },
});
const mapData = (graph: SimpleFlowGraph, match: (data: Record<string, unknown>) => boolean, extra: object) => ({
  ...graph,
  nodes: graph.nodes.map((node) =>
    node.data && match(node.data) ? { ...node, data: { ...node.data, ...extra } } : node,
  ),
});

const fitting: Record<string, SimpleFlowGraph> = {
  empty: { nodes: [], edges: [] },
  'one device': build({ devices: [plug()], healthMonitoring: false }),
  'start only': build({ devices: [plug({ end: null })], healthMonitoring: false }),
  'end only': build({ devices: [plug({ start: null })], healthMonitoring: false }),
  'health on': build({ devices: [plug()], healthMonitoring: true }),
  'WAGO set with an argument': build({ devices: [wago], healthMonitoring: true }),
  'same device on two parts': build({ devices: [plug(), plug({ part: 'second' })], healthMonitoring: true }),
  'two devices': build({ devices: [plug(), wago], healthMonitoring: false }),
};

const healthOn = fitting['health on'];
const notFitting: Record<string, SimpleFlowGraph> = {
  'an extra node': {
    ...healthOn,
    nodes: [...healthOn.nodes, { id: 'x', type: 'processing.wait', position: { x: 0, y: 0 }, data: {} }],
  },
  'another failure handling': mapData(healthOn, (data) => data.action === 'on', {
    failureBehavior: 'log-and-continue',
  }),
  'several parts': mapData(healthOn, (data) => data.action === 'off', { parts: ['a', 'b'] }),
  'another health reason': mapData(healthOn, (data) => data.status === 'unhealthy', { reason: 'Fuse blown' }),
  'another health identifier': mapData(healthOn, (data) => data.status === 'healthy', { identifier: 'plug' }),
  'health without checking the current state': mapData(healthOn, (data) => data.startWhen === 'becomes', {
    checkCurrent: false,
  }),
  'partial health monitoring': {
    ...healthOn,
    nodes: healthOn.nodes.filter((node) => node.data?.['status'] !== 'healthy'),
  },
  'malformed node data': {
    nodes: [{ id: 'a', type: 'output.device.control', position: { x: 0, y: 0 }, data: null }],
    edges: [],
  },
};

describe('the frozen simple-flow matcher of the editor mode migration', () => {
  it.each(Object.entries(fitting))('agrees with the shared module that %s fits', (_name, graph) => {
    expect(fromGraph(graph).removed).toEqual([]);
    expect(fitsSimpleFlow(graph)).toBe(true);
  });

  it.each(Object.entries(notFitting))('agrees with the shared module that %s does not fit', (_name, graph) => {
    expect(fromGraph(graph).removed).not.toEqual([]);
    expect(fitsSimpleFlow(graph)).toBe(false);
  });
});
