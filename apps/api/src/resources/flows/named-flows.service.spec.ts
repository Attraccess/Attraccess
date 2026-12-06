import { BadRequestException, NotFoundException } from '@nestjs/common';
import { FlowRecord, ResourceFlowNodeType } from '@attraccess/application-models';
import type { FlowCanvas } from './flow-graph.port';
import type { AuditActor, AuditEvent } from '../../audit/recorder/audit-event';
import { GLOBAL_FLOWS, NamedFlowsService } from './named-flows.service';
import { ResourceFlowsService } from './resource-flows.service';
import { getCoreNodeFlowScopes } from './schemas/core-node-schemas';
import { getNodeFlowScopes } from './schemas/node-flow-scopes';
import { registerPluginFlowNodes } from '../../plugin-system/flows/node-registry';

const T = ResourceFlowNodeType;
const testActor: AuditActor = { id: 7, authenticationMethod: 'session' };

describe('node flow scopes', () => {
  it('limits button and metering nodes to resource flows and allows everything else in both', () => {
    const resourceOnly = [
      T.INPUT_BUTTON,
      T.INPUT_METERING_START,
      T.INPUT_METERING_COLLECT,
      T.OUTPUT_METERING_READY,
      T.OUTPUT_METERING_REPORT,
    ];
    for (const type of Object.values(T)) {
      expect(getCoreNodeFlowScopes(type)).toEqual(resourceOnly.includes(type) ? ['resource'] : ['resource', 'global']);
    }
  });

  it('knows no scopes for unknown types', () => {
    expect(getNodeFlowScopes('plugin.nobody.unknown')).toBeUndefined();
  });
});

describe('NamedFlowsService with global flows', () => {
  const flow: FlowRecord = {
    id: 5,
    name: 'Notify',
    description: null,
    enabled: true,
    scope: 'global',
    resourceId: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };
  const timestamps = { createdAt: new Date(0), updatedAt: new Date(0) };
  const emptyCanvas: FlowCanvas = { nodes: [], edges: [] };

  /** A fake store: replace* mimics the atomic unit (audit factory first fails => nothing saved or recorded). */
  const graph = {
    findFlow: jest.fn(),
    createFlow: jest.fn(),
    updateFlow: jest.fn(),
    listFlows: jest.fn(),
    findFlowNodes: jest.fn(),
    loadCanvas: jest.fn(),
    replaceCanvas: jest.fn(),
    deleteFlow: jest.fn(),
  };
  const subscribe = jest.fn();
  const audit = { record: jest.fn().mockResolvedValue({ status: 'recorded' }) };
  const resourceFlows = new ResourceFlowsService(
    {} as never,
    {} as never,
    { subscribe: subscribe.mockResolvedValue(undefined) } as never,
  );
  const emit = jest.fn();
  const service = new NamedFlowsService(graph as never, resourceFlows, audit as never, {} as never, { emit } as never);

  const position = { x: 0, y: 0 };

  beforeEach(() => {
    jest.clearAllMocks();
    flow.enabled = true;
    graph.findFlow.mockImplementation(async () => ({ ...flow }));
    graph.createFlow.mockImplementation(async (draft) => ({ ...flow, id: 6, ...draft }));
    graph.updateFlow.mockImplementation(async (row) => row);
    graph.findFlowNodes.mockResolvedValue([]);
    graph.deleteFlow.mockImplementation(async (_id: number, factory: (c: FlowCanvas) => AuditEvent) => {
      await audit.record(factory(emptyCanvas));
      return true;
    });
    // Like the real store: the audit row is built from the replaced canvas and recorded with the write.
    graph.replaceCanvas.mockImplementation(
      async (
        flowId: number,
        canvas: { nodes: { data?: object }[]; edges: object[] },
        factory: (c: FlowCanvas) => AuditEvent | undefined,
      ) => {
        const event = factory(emptyCanvas);
        if (event) await audit.record(event);
        return {
          previous: emptyCanvas,
          saved: {
            nodes: canvas.nodes.map((n) => ({ ...n, data: n.data ?? {}, ...timestamps, resourceId: null, flowId })),
            edges: canvas.edges.map((e) => ({ ...e, ...timestamps, resourceId: null, flowId })),
          },
        };
      },
    );
  });

  it('saves nodes and edges with flowId and without resourceId', async () => {
    const result = await service.saveCanvas(
      GLOBAL_FLOWS,
      5,
      {
        nodes: [
          { id: 'a', type: T.INPUT_RESOURCE_USAGE_STARTED, position, data: {} },
          { id: 'b', type: T.OUTPUT_HTTP_SEND_REQUEST, position, data: { url: 'https://example.com', method: 'POST' } },
        ],
        edges: [{ id: 'e', source: 'a', sourceHandle: 'output', target: 'b', targetHandle: 'input' }],
      },
      testActor,
    );

    expect(graph.replaceCanvas).toHaveBeenCalledWith(5, expect.anything(), expect.any(Function));
    expect(result.nodes).toEqual([
      expect.objectContaining({ flowId: 5, resourceId: null }),
      expect.objectContaining({ flowId: 5, resourceId: null }),
    ]);
    expect(result.edges[0]).toMatchObject({ flowId: 5, resourceId: null });
  });

  it('rejects a canvas with a node that is resource-only and names it', async () => {
    await expect(
      service.saveCanvas(
        GLOBAL_FLOWS,
        5,
        {
          nodes: [
            { id: 'ok', type: T.INPUT_RESOURCE_USAGE_STARTED, position, data: {} },
            { id: 'btn-1', type: T.INPUT_BUTTON, position, data: { label: 'Go' } },
          ],
          edges: [],
        },
        testActor,
      ),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.saveCanvas(
        GLOBAL_FLOWS,
        5,
        { nodes: [{ id: 'btn-1', type: T.INPUT_BUTTON, position, data: {} }], edges: [] },
        testActor,
      ),
    ).rejects.toMatchObject({
      response: { message: [expect.stringContaining('btn-1')], nodes: [{ nodeId: 'btn-1', nodeType: T.INPUT_BUTTON }] },
    });
    expect(graph.replaceCanvas).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects an edge whose source is not on the canvas and names it', async () => {
    await expect(
      service.saveCanvas(
        GLOBAL_FLOWS,
        5,
        {
          nodes: [{ id: 'ok', type: T.INPUT_RESOURCE_USAGE_STARTED, position, data: {} }],
          edges: [{ id: 'gone', source: 'deleted', target: 'ok', sourceHandle: null, targetHandle: null }],
        },
        testActor,
      ),
    ).rejects.toMatchObject({
      response: {
        message: [expect.stringContaining('gone')],
        edges: [{ edgeId: 'gone', source: 'deleted', target: 'ok' }],
      },
    });
    expect(graph.replaceCanvas).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects a canvas that uses an id twice with 400 and names it', async () => {
    const node = { id: 'twice', type: T.INPUT_RESOURCE_USAGE_STARTED, position, data: {} };
    const edge = { id: 'edge', source: 'twice', target: 'twice', sourceHandle: null, targetHandle: null };

    await expect(
      service.saveCanvas(GLOBAL_FLOWS, 5, { nodes: [node, node], edges: [edge, edge] }, testActor),
    ).rejects.toMatchObject({ status: 400, response: { nodeIds: ['twice'], edgeIds: ['edge'] } });
    expect(graph.replaceCanvas).not.toHaveBeenCalled();
  });

  it('records nothing when the database rejects a canvas save', async () => {
    graph.replaceCanvas.mockRejectedValueOnce(new Error('database rejected write'));
    await expect(
      service.saveCanvas(
        GLOBAL_FLOWS,
        5,
        { nodes: [{ id: 'a', type: T.INPUT_RESOURCE_USAGE_STARTED, position, data: {} }], edges: [] },
        testActor,
      ),
    ).rejects.toThrow('database rejected write');
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('records nothing when the database rejects a create, an update or a delete', async () => {
    graph.createFlow.mockRejectedValueOnce(new Error('database rejected write'));
    await expect(service.create(GLOBAL_FLOWS, { name: 'New' }, testActor)).rejects.toThrow('database rejected write');
    graph.updateFlow.mockRejectedValueOnce(new Error('database rejected write'));
    await expect(service.update(GLOBAL_FLOWS, 5, { name: 'Renamed' }, testActor)).rejects.toThrow(
      'database rejected write',
    );
    graph.deleteFlow.mockRejectedValueOnce(new Error('database rejected delete'));
    await expect(service.delete(GLOBAL_FLOWS, 5, testActor)).rejects.toThrow('database rejected delete');
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('subscribes to MQTT topics of new nodes of an enabled flow only', async () => {
    const mqtt = { id: 'm', type: T.INPUT_MQTT_MESSAGE_RECEIVED, position, data: { serverId: 2, topic: 'a/b' } };
    await service.saveCanvas(GLOBAL_FLOWS, 5, { nodes: [mqtt], edges: [] }, testActor);
    expect(subscribe).toHaveBeenCalledWith(2, 'a/b');

    subscribe.mockClear();
    flow.enabled = false;
    await service.saveCanvas(GLOBAL_FLOWS, 5, { nodes: [mqtt], edges: [] }, testActor);
    expect(subscribe).not.toHaveBeenCalled();

    // Turning the flow on subscribes the topics of its stored nodes.
    graph.findFlowNodes.mockResolvedValue([{ ...mqtt, flowId: 5 }]);
    await service.update(GLOBAL_FLOWS, 5, { enabled: true }, testActor);
    expect(subscribe).toHaveBeenCalledWith(2, 'a/b');
  });

  it('only looks up flows of the global scope', async () => {
    await service.get(GLOBAL_FLOWS, 5);
    expect(graph.findFlow).toHaveBeenCalledWith(5, GLOBAL_FLOWS);
    // Readers only care about the flows of resources.
    expect(emit).not.toHaveBeenCalled();
  });

  describe('name, description and enabled', () => {
    it('rejects a null or blank name and a null enabled with 400 and saves nothing', async () => {
      for (const dto of [{ name: null }, { name: '   ' }, { enabled: null }]) {
        await expect(service.update(GLOBAL_FLOWS, 5, dto as never, testActor)).rejects.toBeInstanceOf(
          BadRequestException,
        );
      }
      await expect(service.create(GLOBAL_FLOWS, { name: '  ' }, testActor)).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.update(GLOBAL_FLOWS, 5, { enabled: 'yes' } as never, testActor)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(graph.createFlow).not.toHaveBeenCalled();
      expect(graph.updateFlow).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('trims the name and clears the description with null', async () => {
      graph.findFlow.mockResolvedValue({ ...flow, description: 'old' });
      await expect(
        service.update(GLOBAL_FLOWS, 5, { name: '  Renamed ', description: null }, testActor),
      ).resolves.toMatchObject({
        name: 'Renamed',
        description: null,
        enabled: true,
      });
      await expect(
        service.create(GLOBAL_FLOWS, { name: ' New ', description: '  ' }, testActor),
      ).resolves.toMatchObject({
        name: 'New',
        description: null,
        enabled: true,
        scope: 'global',
      });
    });
  });

  it('passes the global flow context to resolveConfigSchema, with purpose for previews', async () => {
    const schema = { type: 'object', properties: { channelId: { type: 'string' } } };
    const resolve = jest.fn().mockResolvedValue(schema);
    registerPluginFlowNodes('context-test', [
      {
        type: 'plugin.context-test.dynamic',
        label: 'Dynamic',
        inputs: ['input'],
        outputs: [],
        isOutput: true,
        flowScopes: ['resource', 'global'],
        resolveConfigSchema: resolve,
        execute: jest.fn(),
      },
    ]);
    await expect(
      service.resolveNodeSchema(GLOBAL_FLOWS, 5, 'plugin.context-test.dynamic', { a: 1 }),
    ).resolves.toMatchObject({
      configSchema: schema,
    });
    expect(resolve).toHaveBeenLastCalledWith({ a: 1 }, { flowScope: 'global', resourceId: null, flowId: 5 });
    await service.resolveNodeSchema(GLOBAL_FLOWS, 5, 'plugin.context-test.dynamic', { a: 2 }, 'preview');
    expect(resolve).toHaveBeenLastCalledWith(
      { a: 2 },
      { flowScope: 'global', resourceId: null, flowId: 5, purpose: 'preview' },
    );
  });

  it('reports a missing flow', async () => {
    graph.findFlow.mockResolvedValue(null);
    await expect(service.getCanvas(GLOBAL_FLOWS, 99)).rejects.toThrow(NotFoundException);
    await expect(service.delete(GLOBAL_FLOWS, 99, testActor)).rejects.toThrow(NotFoundException);
    await expect(service.update(GLOBAL_FLOWS, 99, { name: 'Renamed' }, testActor)).rejects.toThrow(NotFoundException);
    await expect(service.delete(GLOBAL_FLOWS, 99, testActor)).rejects.toThrow(NotFoundException);
    await expect(service.saveCanvas(GLOBAL_FLOWS, 99, { nodes: [], edges: [] }, testActor)).rejects.toThrow(
      NotFoundException,
    );
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('deletes the flow with an audit event built from the canvas the store read', async () => {
    await service.delete(GLOBAL_FLOWS, 5, testActor);
    expect(graph.deleteFlow).toHaveBeenCalledWith(5, expect.any(Function));
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'flow.deleted' }));
  });

  it('records nothing when a concurrent delete removed the flow first', async () => {
    graph.deleteFlow.mockResolvedValueOnce(false);
    await service.delete(GLOBAL_FLOWS, 5, testActor);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('refuses to resolve a resource-only plugin node for a global flow', async () => {
    registerPluginFlowNodes('scope-test', [
      {
        type: 'plugin.scope-test.default',
        label: 'd',
        configSchema: {},
        inputs: ['input'],
        outputs: [],
        execute: jest.fn(),
      },
      {
        type: 'plugin.scope-test.both',
        label: 'b',
        configSchema: {},
        inputs: ['input'],
        outputs: [],
        flowScopes: ['resource', 'global'],
        execute: jest.fn(),
      },
    ]);
    await expect(service.resolveNodeSchema(GLOBAL_FLOWS, 5, 'plugin.scope-test.default', {})).rejects.toThrow(
      BadRequestException,
    );
    await expect(service.resolveNodeSchema(GLOBAL_FLOWS, 5, 'plugin.scope-test.both', {})).resolves.toMatchObject({
      supportedFlowScopes: ['resource', 'global'],
    });
    const schemas = await resourceFlows.getNodeSchemas();
    expect(schemas.find((s) => s.type === 'plugin.scope-test.default')?.supportedFlowScopes).toEqual(['resource']);
  });
});
