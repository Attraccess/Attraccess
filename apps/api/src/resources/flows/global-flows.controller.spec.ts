import { DualAuthGuard } from '@attraccess/plugins-backend-sdk';
import { ExecutionContext, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import supertest from 'supertest';
import { ResourceListVisibilityService } from '../visibility/resource-list-visibility.service';
import { GlobalFlowsController } from './global-flows.controller';
import { GLOBAL_FLOWS, NamedFlowsService } from './named-flows.service';
import { ResourceFlowsService } from './resource-flows.service';

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';

// Every route of the controller with a body that reaches the service.
const routes: { method: Method; path: string; body?: object; status: number }[] = [
  { method: 'get', path: '/flows', status: 200 },
  { method: 'post', path: '/flows', body: { name: 'Notify' }, status: 201 },
  { method: 'get', path: '/flows/node-schemas', status: 200 },
  { method: 'get', path: '/flows/5', status: 200 },
  { method: 'patch', path: '/flows/5', body: { enabled: false }, status: 200 },
  { method: 'delete', path: '/flows/5', status: 200 },
  { method: 'get', path: '/flows/5/canvas', status: 200 },
  { method: 'put', path: '/flows/5/canvas', body: { nodes: [], edges: [] }, status: 200 },
  { method: 'post', path: '/flows/5/node-schemas/plugin.test.node', body: { config: {} }, status: 201 },
  { method: 'post', path: '/flows/5/node-previews/plugin.test.node', body: { config: {} }, status: 201 },
  { method: 'get', path: '/flows/5/link-receivers', status: 200 },
];

describe('GlobalFlowsController permissions', () => {
  const permissions = new Set<string>();
  const globalFlows = {
    list: jest.fn().mockResolvedValue([]),
    create: jest.fn().mockResolvedValue({ id: 5 }),
    getNodeSchemas: jest.fn().mockResolvedValue([]),
    get: jest.fn().mockResolvedValue({ id: 5 }),
    update: jest.fn().mockResolvedValue({ id: 5 }),
    delete: jest.fn().mockResolvedValue(undefined),
    getCanvas: jest.fn().mockResolvedValue({ nodes: [], edges: [] }),
    saveCanvas: jest.fn().mockResolvedValue({ nodes: [], edges: [] }),
    resolveNodeSchema: jest.fn().mockResolvedValue({ type: 'plugin.test.node' }),
    listLinkReceivers: jest.fn().mockResolvedValue([]),
  };
  const visibility = { canSee: jest.fn(async (_user: unknown, _resourceId: number) => true) };
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [GlobalFlowsController],
      providers: [
        { provide: NamedFlowsService, useValue: globalFlows },
        { provide: ResourceFlowsService, useValue: globalFlows },
        { provide: ResourceListVisibilityService, useValue: visibility },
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
    await app.init();
  });

  afterAll(() => app.close());

  beforeEach(() => {
    jest.clearAllMocks();
    permissions.clear();
  });

  const send = ({ method, path, body }: (typeof routes)[number]) => {
    const request = supertest(app.getHttpServer())[method](path);
    return body ? request.send(body) : request;
  };

  it.each(routes)('$method $path is forbidden without resources.update', async (route) => {
    permissions.add('resources.read');
    await send(route).expect(403);
    for (const mock of Object.values(globalFlows)) {
      expect(mock).not.toHaveBeenCalled();
    }
  });

  it.each(routes)('$method $path is allowed with resources.update', async (route) => {
    permissions.add('resources.update');
    await send(route).expect(route.status);
  });

  it('passes the signed-in user as the audit actor to every change, and the controller never records itself', async () => {
    permissions.add('resources.update');
    const actor = { id: 9, authenticationMethod: 'session' };
    await send(routes[1]).expect(201);
    await send(routes[4]).expect(200);
    await send(routes[5]).expect(200);
    await send(routes[7]).expect(200);
    expect(globalFlows.create).toHaveBeenCalledWith(GLOBAL_FLOWS, { name: 'Notify' }, actor);
    expect(globalFlows.update).toHaveBeenCalledWith(GLOBAL_FLOWS, 5, { enabled: false }, actor);
    expect(globalFlows.delete).toHaveBeenCalledWith(GLOBAL_FLOWS, 5, actor);
    expect(globalFlows.saveCanvas).toHaveBeenCalledWith(
      GLOBAL_FLOWS,
      5,
      { nodes: [], edges: [] },
      actor,
      expect.any(Function),
    );
  });

  it('lets a target be saved only in resources the user can see, and lists only those receivers', async () => {
    permissions.add('resources.update');
    visibility.canSee.mockResolvedValue(false);
    await send(routes[7]).expect(200);
    const canSee = globalFlows.saveCanvas.mock.calls[0][4] as (resourceId: number) => Promise<boolean>;
    expect(await canSee(3)).toBe(false);
    expect(visibility.canSee).toHaveBeenCalledWith(expect.objectContaining({ id: 9 }), 3);

    await send(routes[routes.length - 1]).expect(200);
    expect(globalFlows.listLinkReceivers).toHaveBeenCalledWith(GLOBAL_FLOWS, 5, expect.any(Function));
    visibility.canSee.mockClear();
    const canList = globalFlows.listLinkReceivers.mock.calls[0][2] as (resourceId: number) => Promise<boolean>;
    expect(await canList(4)).toBe(false);
    expect(visibility.canSee).toHaveBeenCalledWith(expect.objectContaining({ id: 9 }), 4);
  });

  it('asks the visibility check about the signed-in user for each target resource of a saved canvas', async () => {
    permissions.add('resources.update');
    visibility.canSee.mockImplementation(async (_user: unknown, resourceId: number) => resourceId === 3);
    await send(routes[7]).expect(200);

    const canSee = globalFlows.saveCanvas.mock.calls[0][4] as (resourceId: number) => Promise<boolean>;
    expect(await canSee(3)).toBe(true);
    expect(await canSee(4)).toBe(false);
    expect(visibility.canSee.mock.calls).toEqual([
      [expect.objectContaining({ id: 9, effectivePermissions: permissions }), 3],
      [expect.objectContaining({ id: 9, effectivePermissions: permissions }), 4],
    ]);
  });
});
