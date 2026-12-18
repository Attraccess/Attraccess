import { fitsSimpleFlow, fromGraph, toGraph } from './index';
import type { SimpleFlowConfig, SimpleFlowGraph } from './simple-flow-config';

const onOff = { provider: 'custom', deviceId: 'plug-1', part: 'main' };
const must = <T>(value: T | undefined): T => {
  if (value === undefined) throw new Error('missing');
  return value;
};
const counter = () => {
  let n = 0;
  return () => `id-${++n}`;
};
const build = (config: SimpleFlowConfig, existing?: SimpleFlowGraph) => toGraph(config, existing, { newId: counter() });
const plug = (over: Partial<SimpleFlowConfig['devices'][number]> = {}) => ({
  ...onOff,
  start: { action: 'on', args: {} },
  end: { action: 'off', args: {} },
  ...over,
});

describe('simple flow graph mapping', () => {
  const configs: Record<string, SimpleFlowConfig> = {
    'one device, start and end': { devices: [plug()], healthMonitoring: false },
    'start only': { devices: [plug({ end: null })], healthMonitoring: false },
    'end only': { devices: [plug({ start: null })], healthMonitoring: false },
    'two devices': {
      devices: [plug(), plug({ deviceId: 'plug-2', provider: 'shelly' })],
      healthMonitoring: false,
    },
    'health on': { devices: [plug()], healthMonitoring: true },
    'WAGO style set with an argument': {
      devices: [
        plug({
          provider: 'wago',
          deviceId: 'cc100',
          part: 'relay-1',
          start: { action: 'set', args: { value: true } },
          end: { action: 'set', args: { value: false } },
        }),
      ],
      healthMonitoring: true,
    },
    'same device in two entries': {
      devices: [plug(), plug({ part: 'second' })],
      healthMonitoring: true,
    },
    'an end-only device before a start-only one': {
      devices: [plug({ start: null }), plug({ deviceId: 'plug-2', end: null })],
      healthMonitoring: false,
    },
    empty: { devices: [], healthMonitoring: false },
  };

  it.each(Object.entries(configs))('round-trips %s', (_name, config) => {
    const graph = build(config);
    const reading = fromGraph(graph);
    expect(reading.removed).toEqual([]);
    expect(reading.config).toEqual(config);
    expect(fitsSimpleFlow(graph)).toBe(true);
  });

  it('keeps the order of the devices when the stored nodes come back in another order', () => {
    const config = configs['an end-only device before a start-only one'];
    const graph = build(config);
    expect(fromGraph({ ...graph, nodes: [...graph.nodes].reverse() }).config).toEqual(config);
  });

  it('names the device and its health in the unhealthy reason, from the result of its trigger', () => {
    const graph = build(configs['health on']);
    const bad = must(graph.nodes.find((node) => node.data?.['status'] === 'unhealthy'));
    const trigger = must(
      graph.nodes.find((node) => (node.data?.['states'] as string[] | undefined)?.includes('unreachable')),
    );
    const label = trigger.data?.['label'];
    expect(bad.data?.['reason']).toBe(`{{{${label}.deviceName}}} is {{${label}.health}}`);
  });

  it('follows a renamed health trigger in the reason when it rebuilds the graph', () => {
    const graph = build(configs['health on']);
    const nodes = graph.nodes.map((node) =>
      (node.data?.['states'] as string[] | undefined)?.includes('unreachable')
        ? { ...node, data: { ...node.data, label: 'plug_health' } }
        : node,
    );
    const renamed = { ...graph, nodes };
    expect(fromGraph(renamed).removed).toEqual([expect.objectContaining({ kind: 'setting', setting: 'reason' })]);
    const rebuilt = toGraph(fromGraph(renamed).config, renamed);
    expect(fitsSimpleFlow(rebuilt)).toBe(true);
    expect(rebuilt.nodes.find((node) => node.data?.['status'] === 'unhealthy')?.data?.['reason']).toBe(
      '{{{plug_health.deviceName}}} is {{plug_health.health}}',
    );
  });

  it('accepts older edges stored without handles', () => {
    const graph = build(configs['health on']);
    const bare = { ...graph, edges: graph.edges.map((edge) => ({ ...edge, sourceHandle: null, targetHandle: null })) };
    expect(fromGraph(bare)).toEqual({ config: configs['health on'], removed: [] });
  });

  it('never gives two nodes the same label', () => {
    const first = build(configs['an end-only device before a start-only one']);
    const second = toGraph(
      {
        devices: [plug({ deviceId: 'plug-2', end: null }), plug({ deviceId: 'plug-3', end: null })],
        healthMonitoring: true,
      },
      first,
    );
    const labels = second.nodes.map((node) => node.data?.['label']).filter((label) => label !== undefined);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('monitors a device once when it has several parts', () => {
    const graph = build(configs['same device in two entries']);
    expect(graph.nodes.filter((node) => node.type === 'input.device.health-changed')).toHaveLength(2);
    expect(graph.nodes.filter((node) => node.type === 'output.resource.health.set')).toHaveLength(2);
  });

  it('only builds the triggers that have an edge leaving them', () => {
    const types = build(configs['start only']).nodes.map((node) => node.type);
    expect(types).toContain('input.resource.usage.started');
    expect(types).not.toContain('input.resource.usage.stopped');
  });

  it('builds with unique ids, a position per node and the fixed failure handling', () => {
    const graph = build(configs['two devices']);
    expect(new Set(graph.nodes.map((node) => node.id)).size).toBe(graph.nodes.length);
    const positions = graph.nodes.map((node) => `${node.position.x}/${node.position.y}`);
    expect(new Set(positions).size).toBe(graph.nodes.length);
    const control = graph.nodes.find((node) => node.type === 'output.device.control');
    expect(control?.data).toMatchObject({ failureBehavior: 'fail-flow', parts: ['main'] });
  });

  it('places every trigger above its controls, so the edges run down the canvas without crossing a node', () => {
    const graph = build(configs['two devices']);
    const at = (id: string) => graph.nodes.find((node) => node.id === id)?.position as { x: number; y: number };
    for (const edge of graph.edges) {
      expect(at(edge.source).y).toBeLessThan(at(edge.target).y);
    }
  });

  it('reuses the ids and labels of matching nodes and edges', () => {
    const first = build(configs['health on']);
    const labelled = {
      ...first,
      nodes: first.nodes.map((node) =>
        node.type === 'output.device.control' ? { ...node, data: { ...node.data, label: 'laser' } } : node,
      ),
    };
    const second = toGraph({ ...configs['health on'], devices: [plug({ end: null })] }, labelled);
    for (const node of second.nodes) {
      const before = must(first.nodes.find((candidate) => candidate.id === node.id));
      expect(before.type).toBe(node.type);
      expect(before.data?.['action']).toBe(node.data?.['action']);
      expect(before.data?.['status']).toBe(node.data?.['status']);
    }
    expect(second.nodes.find((node) => node.data?.['action'] === 'on')?.data?.['label']).toBe('laser');
    for (const edge of second.edges) expect(first.edges.map((candidate) => candidate.id)).toContain(edge.id);
  });

  describe('what does not fit', () => {
    const base = () => build(configs['health on']);
    const withNode = (graph: SimpleFlowGraph, type: string, data = {}) => ({
      ...graph,
      nodes: [...graph.nodes, { id: 'extra', type, position: { x: 0, y: 0 }, data }],
    });

    it('lists an extra node', () => {
      const reading = fromGraph(withNode(base(), 'processing.wait', { label: 'Pause' }));
      expect(reading.removed).toEqual([{ kind: 'node', nodeId: 'extra', nodeType: 'processing.wait', label: 'Pause' }]);
      expect(reading.config).toEqual(configs['health on']);
    });

    it('lists an extra edge between kept nodes', () => {
      const graph = base();
      const [started, stopped] = [
        graph.nodes.find((node) => node.type === 'input.resource.usage.started'),
        graph.nodes.find((node) => node.type === 'input.resource.usage.stopped'),
      ];
      const reading = fromGraph({
        ...graph,
        edges: [
          ...graph.edges,
          {
            id: 'e',
            source: must(started).id,
            sourceHandle: 'output',
            target: must(stopped).id,
            targetHandle: 'input',
          },
        ],
      });
      expect(reading.removed).toEqual([
        { kind: 'edge', edgeId: 'e', source: must(started).id, target: must(stopped).id },
      ]);
    });

    it('lists a changed failure handling and an unknown setting of a kept node', () => {
      const graph = base();
      const nodes = graph.nodes.map((node) =>
        node.data?.['action'] === 'on'
          ? { ...node, data: { ...node.data, failureBehavior: 'log-and-continue', note: 'x', label: 'Laser plug' } }
          : node,
      );
      const reading = fromGraph({ ...graph, nodes });
      expect(reading.removed.map((item) => (item.kind === 'setting' ? item.setting : item.kind))).toEqual([
        'note',
        'failureBehavior',
      ]);
      expect(reading.removed[0]).toMatchObject({ nodeType: 'output.device.control', label: 'Laser plug' });
      expect(reading.config).toEqual(configs['health on']);
    });

    it('removes a control node with several parts, and the usage trigger left without it', () => {
      const graph = base();
      const off = must(graph.nodes.find((node) => node.data?.['action'] === 'off'));
      const stopped = must(graph.nodes.find((node) => node.type === 'input.resource.usage.stopped'));
      const nodes = graph.nodes.map((node) =>
        node.id === off.id ? { ...node, data: { ...node.data, parts: ['a', 'b'] } } : node,
      );
      const reading = fromGraph({ ...graph, nodes });
      expect(reading.removed.map((item) => (item.kind === 'node' ? item.nodeId : item.kind)).sort()).toEqual(
        [off.id, stopped.id].sort(),
      );
      expect(reading.config.devices[0].end).toBeNull();
    });

    it('lists an edge from the failure output of a control', () => {
      const graph = base();
      const on = must(graph.nodes.find((node) => node.data?.['action'] === 'on'));
      const off = must(graph.nodes.find((node) => node.data?.['action'] === 'off'));
      const edge = { id: 'fe', source: on.id, sourceHandle: 'failure', target: off.id, targetHandle: 'input' };
      expect(fromGraph({ ...graph, edges: [...graph.edges, edge] }).removed).toEqual([
        { kind: 'edge', edgeId: 'fe', source: on.id, target: off.id },
      ]);
    });

    it('lists health settings that simple mode sets itself', () => {
      const graph = base();
      const nodes = graph.nodes.map((node) => {
        if (node.data?.['status'] === 'healthy') return { ...node, data: { ...node.data, identifier: 'plug' } };
        if ((node.data?.['states'] as string[] | undefined)?.includes('reachable')) {
          return { ...node, data: { ...node.data, checkCurrent: false } };
        }
        return node;
      });
      expect(
        fromGraph({ ...graph, nodes })
          .removed.map((item) => (item.kind === 'setting' ? item.setting : item.kind))
          .sort(),
      ).toEqual(['checkCurrent', 'identifier']);
    });

    it('lists a second usage trigger and a trigger with settings', () => {
      const graph = base();
      const started = must(graph.nodes.find((node) => node.type === 'input.resource.usage.started'));
      const nodes = [
        ...graph.nodes.map((node) => (node.id === started.id ? { ...node, data: { onlyFor: 'x' } } : node)),
        { id: 'second', type: 'input.resource.usage.started', position: { x: 0, y: 0 }, data: {} },
      ];
      expect(fromGraph({ ...graph, nodes }).removed).toEqual([
        expect.objectContaining({ kind: 'node', nodeId: 'second' }),
        expect.objectContaining({ kind: 'setting', nodeId: started.id, setting: 'onlyFor' }),
      ]);
    });

    it('lists duplicate nodes', () => {
      const graph = base();
      const copy = must(graph.nodes.find((node) => node.data?.['action'] === 'on'));
      const reading = fromGraph({
        nodes: [...graph.nodes, { ...copy, id: 'dup' }],
        edges: [
          ...graph.edges,
          {
            id: 'dup-edge',
            source: must(graph.nodes.find((node) => node.type === 'input.resource.usage.started')).id,
            sourceHandle: 'output',
            target: 'dup',
            targetHandle: 'input',
          },
        ],
      });
      expect(reading.removed).toEqual([expect.objectContaining({ kind: 'node', nodeId: 'dup' })]);
    });

    it('removes partial health monitoring', () => {
      const graph = base();
      const dropped = must(
        graph.nodes.find((node) => node.data?.['states'] && (node.data['states'] as string[]).includes('reachable')),
      );
      const reading = fromGraph({ ...graph, nodes: graph.nodes.filter((node) => node.id !== dropped.id) });
      expect(reading.config.healthMonitoring).toBe(false);
      expect(reading.removed.filter((item) => item.kind === 'node')).toHaveLength(3);
    });

    it('lists a changed health reason', () => {
      const graph = base();
      const nodes = graph.nodes.map((node) =>
        node.data?.['status'] === 'unhealthy' ? { ...node, data: { ...node.data, reason: 'Fuse blown' } } : node,
      );
      expect(fromGraph({ ...graph, nodes }).removed).toEqual([
        expect.objectContaining({ kind: 'setting', setting: 'reason' }),
      ]);
    });

    it('trimming gives a graph that fits', () => {
      const dirty = withNode(base(), 'processing.wait');
      const trimmed = toGraph(fromGraph(dirty).config, dirty);
      expect(fitsSimpleFlow(trimmed)).toBe(true);
    });

    it('treats an empty graph, and malformed data, safely', () => {
      expect(fitsSimpleFlow({ nodes: [], edges: [] })).toBe(true);
      const odd = {
        nodes: [{ id: 'a', type: 'output.device.control', position: { x: 0, y: 0 }, data: null }],
        edges: [],
      };
      expect(fromGraph(odd).removed).toHaveLength(1);
    });
  });
});
