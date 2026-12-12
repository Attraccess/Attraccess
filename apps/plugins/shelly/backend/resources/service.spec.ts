import {
  EffectivePermissionsGuard,
  type PluginContext,
  type PluginFlowNodeReference,
} from '@attraccess/plugins-backend-sdk';
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { DeviceRegistryService } from '../devices/registry/service';
import type { ShellyDevice } from '../devices/registry/storage';
import { ShellyResourceDevicesController } from './controller';
import type { ShellyReachabilityService } from './reachability.service';
import { ShellyResourceDevicesService } from './service';

const ref = (overrides: Partial<PluginFlowNodeReference>): PluginFlowNodeReference => ({
  id: 'node-1',
  type: 'plugin.shelly.control',
  resourceId: 4,
  resourceName: 'Saw',
  flowId: 6,
  flowName: 'Main',
  data: { deviceId: 7 },
  ...overrides,
});

const device = (id: number, overrides: Partial<ShellyDevice> = {}) =>
  ({
    id,
    name: `Device ${id}`,
    ipAddress: `192.0.2.${id}`,
    generation: 2,
    model: 'SNSW',
    authState: 'required',
    adminPasswordState: 'stored',
    ...overrides,
  }) as ShellyDevice;

function setup(nodes: PluginFlowNodeReference[], devices: ShellyDevice[]) {
  const findNodes = jest.fn(async () => nodes);
  const check = jest.fn(async (targets: { id: number }[]) =>
    targets.map((target) => ({
      reachability: target.id === 8 ? ('offline' as const) : ('online' as const),
      error: target.id === 8 ? 'the device did not answer in time' : null,
      checkedAt: '2030-01-01T00:00:00.000Z',
    })),
  );
  const service = new ShellyResourceDevicesService(
    { hostData: { flows: { findNodes } } } as unknown as PluginContext,
    { list: async () => devices } as unknown as DeviceRegistryService,
    { check } as unknown as ShellyReachabilityService,
  );
  return { service, findNodes, check };
}

describe('Shelly resource devices', () => {
  it("asks for all of the resource's Shelly nodes", async () => {
    const { service, findNodes, check } = setup([], [device(7)]);
    expect(await service.list(4)).toEqual({ resourceId: 4, devices: [], missing: [] });
    expect(findNodes).toHaveBeenCalledWith({
      typePrefix: 'plugin.shelly.',
      resourceId: 4,
      orderById: true,
      limit: 500,
    });
    expect(check).not.toHaveBeenCalled();
  });

  it('groups the nodes by device, probes each device once and links each flow', async () => {
    const { service, check } = setup(
      [
        ref({ id: 'a' }),
        ref({ id: 'b', flowId: 9, flowName: 'Cleanup' }),
        ref({ id: 'c', data: { deviceId: 8 } }),
        ref({ id: 'd', data: { deviceId: 'x' } }),
      ],
      [device(7), device(8, { adminPasswordState: 'rejected' }), device(9)],
    );
    const result = await service.list(4);
    expect(check).toHaveBeenCalledWith([expect.objectContaining({ id: 7 }), expect.objectContaining({ id: 8 })]);
    expect(result.devices.map((entry) => [entry.deviceId, entry.reachability, entry.adminPasswordState])).toEqual([
      [7, 'online', 'stored'],
      [8, 'offline', 'rejected'],
    ]);
    expect(result.devices[0].flows).toEqual([
      { nodeId: 'a', flowId: 6, flowName: 'Main', href: '/resources/4/flows/6?node=a' },
      { nodeId: 'b', flowId: 9, flowName: 'Cleanup', href: '/resources/4/flows/9?node=b' },
    ]);
    expect(result.devices[1]).toMatchObject({
      probeError: 'the device did not answer in time',
      ipAddress: '192.0.2.8',
    });
  });

  it('lists a device that only a state node names', async () => {
    const { service } = setup(
      [
        ref({ id: 'a', type: 'plugin.shelly.state-changed' }),
        ref({ id: 'b', type: 'plugin.shelly.read-state', data: { deviceId: 8 } }),
        ref({ id: 'c', type: 'plugin.shelly.read-state', data: { deviceId: 12 } }),
      ],
      [device(7), device(8)],
    );
    const result = await service.list(4);
    expect(result.devices.map((entry) => entry.deviceId)).toEqual([7, 8]);
    expect(result.missing.map((entry) => entry.deviceId)).toEqual([12]);
  });

  it('never counts a node of another resource or of a global flow', async () => {
    const { service } = setup(
      [
        ref({ id: 'own' }),
        ref({ id: 'other', resourceId: 5, data: { deviceId: 8 } }),
        ref({ id: 'global', resourceId: null, data: { deviceId: 9 } }),
      ],
      [device(7), device(8), device(9)],
    );
    const result = await service.list(4);
    expect(result.devices.map((entry) => entry.deviceId)).toEqual([7]);
    expect(result.missing).toEqual([]);
  });

  it('reports a device that is no longer in the registry, with the flows that name it', async () => {
    const { service, check } = setup([ref({ id: 'a', data: { deviceId: 12 } })], [device(7)]);
    expect(await service.list(4)).toEqual({
      resourceId: 4,
      devices: [],
      missing: [
        { deviceId: 12, flows: [{ nodeId: 'a', flowId: 6, flowName: 'Main', href: '/resources/4/flows/6?node=a' }] },
      ],
    });
    expect(check).toHaveBeenCalledWith([]);
  });

  it('is guarded like the Shelly page', () => {
    const guard = new EffectivePermissionsGuard(new Reflector());
    const context = (permissions: string[]) =>
      ({
        getClass: () => ShellyResourceDevicesController,
        getHandler: () => ShellyResourceDevicesController.prototype.list,
        switchToHttp: () => ({ getRequest: () => ({ user: { id: 1, effectivePermissions: new Set(permissions) } }) }),
      }) as unknown as ExecutionContext;
    expect(() => guard.canActivate(context([]))).toThrow(ForbiddenException);
    expect(guard.canActivate(context(['resources.update']))).toBe(true);
    expect(
      Reflect.getMetadata('attraccess:plugin-resource-id-param', ShellyResourceDevicesController.prototype.list),
    ).toBe('id');
  });
});
