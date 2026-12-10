import { flowNode, hostDataWithFlows } from '../persistence.test-utils';
import { controllerRow, revisionRow } from '../rows.test-utils';
import { spyOnWagoStorage } from '../storage-spy.test-utils';
import { createWagoTestStorage } from '../storage/testing';
import { type ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { EffectivePermissionsGuard, type PluginContext } from '@attraccess/plugins-backend-sdk';
import { WagoDiagnosticsController } from './service';
import { WagoDiagnosticsService } from './service';
import { WagoDiagnosticsStore } from './store';
import type { WagoService } from '../controllers/service';

describe('resource diagnostics', () => {
  async function setup(ids: unknown[], wagoExtras: Partial<WagoService> = {}) {
    // The host flow lookup: the first call lists this resource's nodes, the second the conflicting ones.
    const findNodes = jest
      .fn()
      .mockResolvedValue(ids.map((controllerId) => flowNode({ id: 'n', data: { controllerId } })));
    const storage = createWagoTestStorage();
    const runtime = new WagoDiagnosticsStore();
    const valid = [
      ...new Set(ids.filter((id): id is number => typeof id === 'number' && Number.isSafeInteger(id) && id > 0)),
    ];
    await storage.tables.controllers.insertMany(
      valid.map((id) => controllerRow({ id, name: `Controller ${id}`, hardwareId: `hardware-${id}` })),
    );
    const spy = spyOnWagoStorage(storage);
    const service = new WagoDiagnosticsService(
      { ...spy.context, hostData: hostDataWithFlows(findNodes) } as unknown as PluginContext,
      { diagnostics: runtime, ...wagoExtras } as unknown as WagoService,
    );
    return {
      findNodes,
      controllers: spy.spied.controllers,
      revisions: spy.spied.configurationRevisions,
      service,
      storage,
      runtime,
    };
  }

  it('looks up only the requested resource and batches controller associations', async () => {
    const { findNodes, controllers, revisions, service } = await setup([1, 1, 2]);
    const result = await service.getResource(42);
    expect(findNodes).toHaveBeenCalledWith({
      typePrefix: 'plugin.wago.',
      resourceId: 42,
      orderById: true,
      limit: 1001,
    });
    // One lookup for all controllers and one revision-number aggregate per controller, however many nodes reference
    // them. Neither controller has an applied revision, so no revision row (and no snapshot) is read.
    expect(controllers.find).toHaveBeenCalledTimes(1);
    expect(controllers.find).toHaveBeenCalledWith({ where: { id: { in: [1, 2] } } });
    expect(revisions.aggregate).toHaveBeenCalledTimes(2);
    expect(revisions.aggregate).toHaveBeenCalledWith('revision', { controllerId: 1, state: 'applied' });
    expect(revisions.find).not.toHaveBeenCalled();
    expect(result.controllers.map((controller) => controller.name)).toEqual(['Controller 1', 'Controller 2']);
    expect(result.truncated).toBe(false);
  });
  it("reads only each controller's latest applied revision, not its older snapshots", async () => {
    const { findNodes, revisions, service, storage } = await setup([1]);
    const snapshot = (channel: string) =>
      JSON.stringify({ logicalChannels: [{ id: channel, capabilities: ['output'] }] });
    await storage.tables.configurationRevisions.insertMany([
      revisionRow({ controllerId: 1, revision: 1, state: 'applied', snapshot: snapshot('old') }),
      revisionRow({ controllerId: 1, revision: 2, state: 'applied', snapshot: snapshot('do1') }),
      revisionRow({ controllerId: 1, revision: 3, state: 'pending', snapshot: snapshot('next') }),
    ]);
    const node = flowNode({
      id: 'relay-on',
      resourceId: 42,
      type: 'plugin.wago.command',
      data: { controllerId: 1, channelId: 'do1', action: 'set', expectedConfigurationRevision: 2 },
    });
    findNodes.mockResolvedValueOnce([node]).mockResolvedValueOnce([node]);
    revisions.find.mockClear();

    const [controller] = (await service.getResource(42)).controllers;

    expect(revisions.find).toHaveBeenCalledTimes(1);
    expect(revisions.find).toHaveBeenCalledWith({
      where: { and: [{ state: 'applied' }, { or: [{ controllerId: 1, revision: 2 }] }] },
    });
    expect(controller.references).toEqual([expect.objectContaining({ nodeId: 'relay-on', invalid: false })]);
  });
  it('does no controller work for unrelated resources', async () => {
    const { service, controllers } = await setup([]);
    expect((await service.getResource(42)).controllers).toEqual([]);
    expect(controllers.find).not.toHaveBeenCalled();
  });
  it('bounds nodes and controller work and rejects malformed controller IDs', async () => {
    const { service, controllers } = await setup([
      null,
      '1',
      -1,
      1.5,
      ...Array.from({ length: 1000 }, (_, i) => i + 1),
    ]);
    const result = await service.getResource(42);
    expect(result.invalidControllerReferences).toBe(4);
    expect(result.truncated).toBe(true);
    expect(controllers.find).toHaveBeenCalledWith({
      where: { id: { in: Array.from({ length: 20 }, (_, i) => i + 1) } },
    });
  });
  it('lists each own node once while still flagging channels shared with other resources', async () => {
    const { findNodes, service } = await setup([1]);
    const node = (id: string, resourceId: number, resourceName: string | null = null) =>
      flowNode({
        id,
        resourceId,
        resourceName,
        flowId: resourceId * 10,
        flowName: 'Main flow',
        type: 'plugin.wago.command',
        data: { controllerId: 1, channelId: 'do1' },
      });
    const own = [node('relay-on', 42), node('relay-off', 42)];
    findNodes
      .mockResolvedValueOnce(own)
      // The conflict lookup also returns this resource's own nodes and names the other owners.
      .mockResolvedValueOnce([...own, node('other', 7, 'Workbench outlet')]);
    const [controller] = (await service.getResource(42)).controllers;
    expect(controller.references.map((reference) => [reference.nodeId, reference.conflictResources])).toEqual([
      ['relay-on', [{ id: 7, name: 'Workbench outlet', flowId: 70, flowName: 'Main flow' }]],
      ['relay-off', [{ id: 7, name: 'Workbench outlet', flowId: 70, flowName: 'Main flow' }]],
    ]);
  });
  it('reports two flows of the same resource commanding one channel and names the other flow', async () => {
    const { findNodes, service } = await setup([1]);
    const node = (id: string, flowId: number, flowName: string) =>
      flowNode({
        id,
        resourceId: 42,
        resourceName: 'Lathe',
        flowId,
        flowName,
        type: 'plugin.wago.command',
        data: { controllerId: 1, channelId: 'do1' },
      });
    const own = [node('main-on', 1, 'Main flow'), node('night-off', 2, 'Night')];
    findNodes.mockResolvedValueOnce(own).mockResolvedValueOnce(own);

    const [controller] = (await service.getResource(42)).controllers;

    expect(controller.references.map((reference) => [reference.nodeId, reference.conflictResources])).toEqual([
      ['main-on', [{ id: 42, name: 'Lathe', flowId: 2, flowName: 'Night' }]],
      ['night-off', [{ id: 42, name: 'Lathe', flowId: 1, flowName: 'Main flow' }]],
    ]);
    expect(controller.references[0].href).toBe('/resources/42/flows/1?node=main-on');
  });
  it('flags channels shared with global flows but never lists global nodes as own references', async () => {
    const { findNodes, service } = await setup([1]);
    const own = [
      flowNode({
        id: 'relay-on',
        resourceId: 42,
        type: 'plugin.wago.command',
        data: { controllerId: 1, channelId: 'do1' },
      }),
    ];
    findNodes.mockResolvedValueOnce(own).mockResolvedValueOnce([
      ...own,
      flowNode({
        id: 'global-on',
        flowId: 8,
        flowName: 'Power off all',
        type: 'plugin.wago.command',
        data: { controllerId: 1, channelId: 'do1' },
      }),
      flowNode({
        id: 'unnamed-on',
        flowId: 9,
        type: 'plugin.wago.command',
        data: { controllerId: 1, channelId: 'do1' },
      }),
    ]);
    const [controller] = (await service.getResource(42)).controllers;
    expect(controller.references.map((reference) => reference.nodeId)).toEqual(['relay-on']);
    expect(controller.references[0]).toMatchObject({
      conflict: true,
      conflictResources: [],
      conflictFlows: [
        { id: 8, name: 'Power off all' },
        { id: 9, name: null },
      ],
    });
  });
  it('reports each controller online, offline or unknown, as the controller diagnostics do', async () => {
    const { service, storage, runtime } = await setup([1, 2, 3, 4]);
    const heard = new Date().toISOString();
    const silent = new Date(Date.now() - 3_600_000).toISOString();
    const set = (id: number, lastHeartbeatAt: string, trustState: 'claimed' | 'untrusted' = 'claimed') =>
      storage.tables.controllers.update({ id }, { lastHeartbeatAt, trustState });
    await set(1, heard);
    await set(2, silent);
    await set(3, heard, 'untrusted');
    // A last will outranks a heartbeat that is still fresh.
    await set(4, heard);
    jest.spyOn(runtime, 'connectionLost').mockImplementation((id) => id === 4);

    const { controllers } = await service.getResource(42);

    expect(controllers.map(({ status, since }) => ({ status, since }))).toEqual([
      { status: 'online', since: null },
      { status: 'offline', since: silent },
      { status: 'unknown', since: null },
      { status: 'offline', since: heard },
    ]);
    expect((await service.get(1)).connectivity).toBe('online');
    expect((await service.get(2)).connectivity).toBe('stale');
    expect((await service.get(4)).connectivity).toBe('disconnected');
  });
  it('still reports a controller that is down while the server has not confirmed its runtime, as after a restart', async () => {
    const gate = jest.fn<ReturnType<WagoService['runtimeGate']>, [number]>().mockReturnValue('runtime_check');
    const { service, storage } = await setup([1, 2, 3], { runtimeGate: gate } as Partial<WagoService>);
    const heard = new Date().toISOString();
    const silent = new Date(Date.now() - 3_600_000).toISOString();
    await storage.tables.controllers.update({ id: 1 }, { lastHeartbeatAt: heard, trustState: 'claimed' });
    await storage.tables.controllers.update({ id: 2 }, { lastHeartbeatAt: silent, trustState: 'claimed' });
    await storage.tables.controllers.update({ id: 3 }, { lastHeartbeatAt: silent, trustState: 'claimed' });
    gate.mockImplementation((id) => (id === 3 ? 'runtime_update' : 'runtime_check'));

    const { controllers } = await service.getResource(42);

    expect(controllers.map(({ status, since }) => ({ status, since }))).toEqual([
      { status: 'online', since: null },
      { status: 'offline', since: silent },
      // A runtime being replaced says nothing about reachability.
      { status: 'unknown', since: null },
    ]);
  });
  it('keeps both endpoints behind resources.update', () => {
    const guard = new EffectivePermissionsGuard(new Reflector());
    for (const method of ['get', 'getResource'] as const) {
      const context = (permissions: string[]) =>
        ({
          getClass: () => WagoDiagnosticsController,
          getHandler: () => WagoDiagnosticsController.prototype[method],
          switchToHttp: () => ({ getRequest: () => ({ user: { id: 1, effectivePermissions: new Set(permissions) } }) }),
        }) as unknown as ExecutionContext;
      expect(() => guard.canActivate(context([]))).toThrow(ForbiddenException);
      expect(guard.canActivate(context(['resources.update']))).toBe(true);
    }
  });
  it('delegates the resource endpoint without consulting the controller list', async () => {
    const { service } = await setup([]);
    const getResource = jest.spyOn(service, 'getResource');
    new WagoDiagnosticsController(service).getResource(42);
    expect(getResource).toHaveBeenCalledWith(42);
  });
});
