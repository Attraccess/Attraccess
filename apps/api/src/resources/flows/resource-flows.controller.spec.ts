import { DualAuthGuard } from '@attraccess/plugins-backend-sdk';
import { ExecutionContext, INestApplication, ValidationPipe } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import supertest from 'supertest';
import { AUDIT_RECORDER } from '../../audit/recorder/audit-event';
import { ResourceListVisibilityService } from '../visibility/resource-list-visibility.service';
import { ResourceFlowsExecutorService } from './execution/resource-flows-executor.service';
import { EncryptionService } from '../../encryption/encryption.service';
import { FakeFlowGraphStore, FakeFlowResourceDirectory } from './fixtures/fake-flow-graph-store.test-fixture';
import { FLOW_GRAPH_STORE } from './flow-graph.port';
import { FLOW_RESOURCE_DIRECTORY } from './flow-resource-directory.port';
import { NamedFlowsService } from './named-flows.service';
import { ResourceFlowsController } from './resource-flows.controller';
import { ResourceFlowsService } from './resource-flows.service';
import { ResourceNamedFlowsController } from './resource-named-flows.controller';
import { FlowEditSessionService } from './edit-session/flow-edit-session.service';
import { noFlowEditSessions } from './edit-session/no-edit-mode.test-fixture';

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';

// Resource 7 has the flows 1 and 2, resource 8 has flow 3; flow 4 is global.
const routes: { method: Method; path: string; body?: object; status: number }[] = [
  { method: 'get', path: '', status: 200 },
  { method: 'post', path: '', body: { name: 'Power' }, status: 201 },
  { method: 'get', path: '/1', status: 200 },
  { method: 'patch', path: '/1', body: { enabled: false }, status: 200 },
  { method: 'get', path: '/1/canvas', status: 200 },
  { method: 'put', path: '/1/canvas', body: { nodes: [], edges: [] }, status: 200 },
  { method: 'get', path: '/1/link-receivers', status: 200 },
  { method: 'post', path: '/1/node-schemas/plugin.missing.node', body: { config: {} }, status: 404 },
  { method: 'post', path: '/1/node-previews/plugin.missing.node', body: { config: {} }, status: 404 },
  { method: 'delete', path: '/1', status: 200 },
];

describe('resource flow routes', () => {
  const permissions = new Set<string>();
  let graph: FakeFlowGraphStore;
  const resources = new FakeFlowResourceDirectory();
  resources.addResource(7);
  resources.addResource(8);
  let app: INestApplication;
  const executor = { findButtons: jest.fn(async (): Promise<object[]> => []) };

  beforeAll(async () => {
    const proxy = new Proxy({} as FakeFlowGraphStore, {
      get: (_target, key: keyof FakeFlowGraphStore) => {
        const value = graph?.[key];
        return typeof value === 'function' ? value.bind(graph) : value;
      },
    });
    const moduleRef = await Test.createTestingModule({
      controllers: [ResourceFlowsController, ResourceNamedFlowsController],
      providers: [
        NamedFlowsService,
        {
          provide: ResourceFlowsService,
          useFactory: () => new ResourceFlowsService(proxy, resources, {} as never),
        },
        { provide: FLOW_GRAPH_STORE, useValue: proxy },
        { provide: FLOW_RESOURCE_DIRECTORY, useValue: resources },
        { provide: AUDIT_RECORDER, useValue: { record: jest.fn().mockResolvedValue({}) } },
        { provide: EventEmitter2, useValue: new EventEmitter2() },
        { provide: EncryptionService, useValue: {} },
        { provide: ResourceFlowsExecutorService, useValue: executor },
        { provide: FlowEditSessionService, useValue: noFlowEditSessions() },
        { provide: ResourceListVisibilityService, useValue: { canSee: jest.fn(async () => true) } },
      ],
    })
      .overrideGuard(DualAuthGuard)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          context.switchToHttp().getRequest().user = { id: 9, effectivePermissions: permissions };
          return true;
        },
      })
      .compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true }));
    await app.init();
  });

  afterAll(() => app.close());

  beforeEach(() => {
    jest.clearAllMocks();
    permissions.clear();
    graph = new FakeFlowGraphStore();
    graph.addFlow({ name: 'Main flow', scope: 'resource', resourceId: 7 });
    graph.addFlow({ name: 'Second', scope: 'resource', resourceId: 7, enabled: false });
    graph.addFlow({ name: 'Other machine', scope: 'resource', resourceId: 8 });
    graph.addFlow({ name: 'Global' });
    graph.addNode({ id: 'n', type: 'input.button' as never, flowId: 1, resourceId: 7 });
  });

  const send = (method: Method, path: string, body?: object) => {
    const request = supertest(app.getHttpServer())[method](path);
    return body ? request.send(body) : request;
  };
  const base = '/resources/7/flows';

  it.each(routes)('$method flows$path is forbidden without resources.update', async ({ method, path, body }) => {
    permissions.add('resources.read');
    await send(method, base + path, body).expect(403);
    expect(graph.calls).toEqual([]);
  });

  it.each(routes)(
    '$method flows$path answers $status with resources.update',
    async ({ method, path, body, status }) => {
      permissions.add('resources.update');
      await send(method, base + path, body).expect(status);
    },
  );

  it.each(routes.filter(({ path }) => path.startsWith('/1')))(
    '$method flows$path is a 404 for a flow of another resource and for a global flow',
    async ({ method, path, body }) => {
      permissions.add('resources.update');
      for (const flowId of [3, 4, 99]) {
        await send(method, base + path.replace('/1', `/${flowId}`), body).expect(404);
      }
      expect(graph.flows).toHaveLength(4);
    },
  );

  it('offers the buttons the store lists for the resource', async () => {
    executor.findButtons.mockResolvedValueOnce([
      { id: 'n', type: 'input.button', data: { label: 'Saved' }, flowId: 1, resourceId: 7 },
      { id: 'test-button', type: 'input.button', data: { label: 'Tested' }, flowId: 2, resourceId: 7 },
    ]);
    const { body } = await send('get', '/resources/7/flow/buttons').expect(200);
    expect(body.map((button: { id: string }) => button.id)).toEqual(['n', 'test-button']);
    expect(executor.findButtons).toHaveBeenCalledWith([7]);
  });

  it('lists only the flows of the resource with their node counts and without internals', async () => {
    permissions.add('resources.update');
    const { body } = await send('get', base).expect(200);
    expect(body.map((flow: object) => Object.keys(flow).sort())[0]).toEqual(
      ['createdAt', 'description', 'editorMode', 'enabled', 'id', 'name', 'nodeCount', 'stopped', 'updatedAt'].sort(),
    );
    expect(body.map((flow: { name: string; nodeCount: number }) => [flow.name, flow.nodeCount])).toEqual([
      ['Main flow', 1],
      ['Second', 0],
    ]);
  });

  it('answers 404 for an unknown resource', async () => {
    permissions.add('resources.update');
    await send('get', '/resources/99/flows').expect(404);
    await send('post', '/resources/99/flows', { name: 'Power' }).expect(404);
  });

  it('validates name, description and enabled', async () => {
    permissions.add('resources.update');
    for (const body of [{}, { name: '   ' }, { name: 'x'.repeat(201) }, { name: 'a', description: 'd'.repeat(2001) }]) {
      await send('post', base, body).expect(400);
    }
    for (const body of [{ name: null }, { name: ' ' }, { enabled: null }]) {
      await send('patch', `${base}/1`, body).expect(400);
    }
    const { body } = await send('post', base, { name: '  Power  ' }).expect(201);
    expect(body).toMatchObject({ name: 'Power', description: null, enabled: true });
  });

  it('lists the receivers of the resource and of the global flows, and none of another resource', async () => {
    permissions.add('resources.update');
    graph.addNode({ id: 'r-main', type: 'link.in' as never, flowId: 1, resourceId: 7, data: { name: 'Power off' } });
    graph.addNode({ id: 'r-second', type: 'link.in' as never, flowId: 2, resourceId: 7, data: { name: 'Alarm' } });
    graph.addNode({ id: 'r-other', type: 'link.in' as never, flowId: 3, resourceId: 8, data: { name: 'Hidden' } });
    graph.addNode({ id: 'r-global', type: 'link.in' as never, flowId: 4, data: { name: 'Notify' } });

    const { body } = await send('get', `${base}/1/link-receivers`).expect(200);

    expect(body.map((receiver: { nodeId: string }) => receiver.nodeId).sort()).toEqual([
      'r-global',
      'r-main',
      'r-second',
    ]);
    expect(body.find((receiver: { nodeId: string }) => receiver.nodeId === 'r-second')).toEqual({
      nodeId: 'r-second',
      name: 'Alarm',
      flowId: 2,
      flowName: 'Second',
      flowEnabled: false,
      flowStopped: false,
      flowScope: 'resource',
      resourceId: 7,
      resourceName: 'Resource 7',
    });
  });

  it.each([
    ['get', '/resources/7/flow'],
    ['put', '/resources/7/flow'],
    ['get', '/resources/7/flow/logs'],
    ['get', '/resources/7/flow/logs/recording'],
    ['post', '/resources/7/flow/logs/recording/keep-alive'],
    ['get', '/resources/7/flow/logs/live'],
    ['get', '/resources/7/flows/1/logs'],
    ['get', '/resources/7/flows/1/logs/live'],
  ] as const)('no longer has %s %s', async (method, path) => {
    permissions.add('resources.update');
    await send(method, path).expect(404);
  });
});
