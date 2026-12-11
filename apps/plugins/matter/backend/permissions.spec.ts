import {
  DualAuthGuard,
  EffectivePermissionsGuard,
  PLUGIN_RESOURCE_VISIBILITY_HOST,
  validatePluginPermissionsDeclaration,
} from '@attraccess/plugins-backend-sdk';
import { ForbiddenException, Logger, type ExecutionContext, type INestApplication, type Type } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { MatterConnectionService } from './connection/connection.service';
import { MatterConnectionController } from './connection/controller';
import { MatterSettingsService } from './connection/settings.service';
import { MatterCommandService } from './commands/command.service';
import { MatterCommandsController } from './commands/controller';
import { MatterEndpointReadService } from './commands/read.service';
import { MatterBluetoothController } from './ble/controller';
import { MatterBleService } from './ble/service';
import { MatterCommissioningController } from './commissioning/controller';
import { MatterCommissioningService } from './commissioning/commissioning.service';
import { MatterNodeRemovalService } from './commissioning/removal.service';
import { MatterNodeSharingService } from './commissioning/sharing.service';
import { MatterDevicesController } from './devices/controller';
import { MatterHistoryService } from './devices/history.service';
import { MatterLabelService } from './devices/label.service';
import { MatterDeviceReadService } from './devices/live.service';
import { MatterEndpointStateService } from './devices/state.service';
import { MatterBatterySettingsController } from './battery/controller';
import { MatterBatterySettingsService } from './battery/settings.service';
import { MatterOverviewController } from './devices/overview.controller';
import { MatterDeviceOverviewService } from './devices/overview.service';
import { MatterResourceDevicesController } from './devices/resource-devices.controller';
import { MatterResourceDevicesService } from './devices/resource-devices.service';
import { MatterFabricController } from './fabric/controller';
import { MatterFabricService } from './fabric/fabric.service';
import { MatterOperationGate } from './commissioning/operation-gate';
import { MATTER_PAGE_PERMISSIONS } from './permission-keys';
import {
  HOST_KEYS,
  MATTER_OPERATIONS,
  MATTER_PERMISSIONS,
  REQUIRES_CONFIRMATION,
  SESSION_ONLY_OPERATIONS,
  type MatterOperation,
} from './permissions';
import plugin from './plugin';

const ALL_KEYS = MATTER_PERMISSIONS.permissions.map((permission) => permission.key as string);
// The generic plugin-management key that guarded Matter before ATT-1003; it must open nothing here.
const PLUGINS_MANAGE = ['system', 'plugins', 'manage'].join('.');
const ID = '3f2c8a0e-6b7d-4c19-9d3f-0a1b2c3d4e5f';
const NODE = '5';

// The controllers the plugin actually mounts, so an unlisted controller cannot slip past the coverage test.
const REGISTERED = (plugin.register({} as never).controllers ?? []) as Type[];

type Route = [
  controller: Type,
  handler: string,
  operation: MatterOperation,
  method: 'get' | 'put' | 'post' | 'patch' | 'delete',
  path: string,
];

// Every HTTP route of the plugin, its operation in the permission map, and how to call it.
const ROUTES: Route[] = [
  [MatterConnectionController, 'get', 'connectionSettings', 'get', '/matter/connection'],
  [MatterConnectionController, 'put', 'connectionSave', 'put', '/matter/connection'],
  [MatterConnectionController, 'remove', 'connectionRemove', 'delete', '/matter/connection'],
  [MatterConnectionController, 'reconnect', 'connectionReconnect', 'post', '/matter/connection/reconnect'],
  [MatterConnectionController, 'status', 'connectionStatus', 'get', '/matter/connection/status'],
  [MatterBatterySettingsController, 'get', 'connectionSettings', 'get', '/matter/battery-settings'],
  [MatterBatterySettingsController, 'put', 'connectionSave', 'put', '/matter/battery-settings'],
  [MatterFabricController, 'status', 'fabricStatus', 'get', '/matter/fabric'],
  [MatterFabricController, 'create', 'fabricCreate', 'post', '/matter/fabric/create'],
  [MatterDevicesController, 'listNodes', 'nodeList', 'get', '/matter/nodes'],
  [MatterOverviewController, 'overview', 'deviceOverview', 'get', '/matter/overview'],
  [MatterResourceDevicesController, 'list', 'resourceDevices', 'get', '/matter/resources/4/devices'],
  [MatterDevicesController, 'getNode', 'nodeGet', 'get', `/matter/nodes/${NODE}`],
  [MatterDevicesController, 'nodeHealth', 'nodeHealth', 'get', `/matter/nodes/${NODE}/health`],
  [MatterDevicesController, 'nodeHistory', 'nodeHistory', 'get', `/matter/nodes/${NODE}/history`],
  [MatterDevicesController, 'writeLabel', 'nodeLabel', 'put', `/matter/nodes/${NODE}/label`],
  [MatterDevicesController, 'endpointState', 'endpointState', 'get', `/matter/nodes/${NODE}/endpoints/1/state`],
  [MatterDevicesController, 'profileCatalogue', 'profileCatalogue', 'get', '/matter/profiles'],
  [MatterCommandsController, 'execute', 'directCommand', 'post', `/matter/nodes/${NODE}/endpoints/1/commands`],
  [MatterCommandsController, 'get', 'commandStatus', 'get', `/matter/commands/${ID}`],
  [MatterCommandsController, 'read', 'endpointRead', 'post', `/matter/nodes/${NODE}/endpoints/1/read`],
  [MatterCommissioningController, 'start', 'commissioningStart', 'post', '/matter/commissioning/sessions'],
  [MatterCommissioningController, 'readiness', 'commissioningReadiness', 'get', '/matter/commissioning/readiness'],
  [MatterCommissioningController, 'current', 'commissioningStatus', 'get', '/matter/commissioning/sessions/current'],
  [MatterCommissioningController, 'get', 'commissioningStatus', 'get', `/matter/commissioning/sessions/${ID}`],
  [MatterCommissioningController, 'cancel', 'commissioningStart', 'delete', `/matter/commissioning/sessions/${ID}`],
  [
    MatterCommissioningController,
    'finish',
    'commissioningStart',
    'post',
    `/matter/commissioning/sessions/${ID}/finish`,
  ],
  [MatterCommissioningController, 'remove', 'commissioningRemoveFromFabric', 'post', `/matter/nodes/${NODE}/remove`],
  [MatterCommissioningController, 'share', 'commissioningShare', 'post', `/matter/nodes/${NODE}/share`],
  [MatterCommissioningController, 'revokeShare', 'commissioningShare', 'delete', `/matter/nodes/${NODE}/share`],
  [MatterBluetoothController, 'readers', 'commissioningBluetooth', 'get', '/matter/commissioning/bluetooth/readers'],
  [MatterBluetoothController, 'scan', 'commissioningBluetooth', 'post', '/matter/commissioning/bluetooth/scan'],
  [
    MatterBluetoothController,
    'ready',
    'commissioningBluetooth',
    'post',
    `/matter/commissioning/bluetooth/relays/${ID}/ready`,
  ],
  [
    MatterBluetoothController,
    'heartbeat',
    'commissioningBluetooth',
    'post',
    `/matter/commissioning/bluetooth/relays/${ID}/heartbeat`,
  ],
  [
    MatterBluetoothController,
    'answer',
    'commissioningBluetooth',
    'post',
    `/matter/commissioning/bluetooth/relays/${ID}/answers`,
  ],
];

function guardAllows(controller: Type, handler: string, granted: string[]): boolean {
  const guard = new EffectivePermissionsGuard(new Reflector());
  const context = {
    getHandler: () => controller.prototype[handler],
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => ({ user: { id: 1, effectivePermissions: new Set(granted) } }) }),
  } as unknown as ExecutionContext;
  try {
    return guard.canActivate(context) === true;
  } catch (error) {
    if (error instanceof ForbiddenException) return false;
    throw error;
  }
}

describe('Matter permission declaration', () => {
  it('declares the six Matter and Thread keys with EN/DE texts, granted by default to administrator and resource-manager', () => {
    expect(() => validatePluginPermissionsDeclaration(MATTER_PERMISSIONS)).not.toThrow();
    expect(plugin.permissions).toBe(MATTER_PERMISSIONS);
    expect(ALL_KEYS).toEqual([
      'matter.devices.read',
      'matter.devices.manage',
      'matter.devices.commission',
      'matter.devices.command-direct',
      'thread.network.read',
      'thread.network.manage',
    ]);
    for (const permission of MATTER_PERMISSIONS.permissions) {
      expect(permission.defaultRoles).toEqual(['administrator', 'resource-manager']);
    }
  });

  it('maps every operation only to declared keys, and records the future operations and the confirmation list', () => {
    for (const keys of Object.values(MATTER_OPERATIONS)) {
      expect(keys.length).toBeGreaterThan(0);
      for (const key of keys) expect([...ALL_KEYS, ...HOST_KEYS]).toContain(key);
    }
    expect(HOST_KEYS).toEqual(['resources.update']);
    // ATT-1556 decision 4: the resource page tile needs the resource key and read, never read alone.
    expect(MATTER_OPERATIONS.resourceDevices).toEqual(['resources.update', 'matter.devices.read']);
    expect(MATTER_OPERATIONS.attestationOverride).toEqual(['matter.devices.commission', 'matter.devices.manage']);
    expect(MATTER_OPERATIONS.directCommand).toEqual(['matter.devices.command-direct']);
    expect(MATTER_OPERATIONS.commissioningShare).toEqual(['matter.devices.commission']);
    expect(MATTER_OPERATIONS.otaStatus).toEqual(['matter.devices.read']);
    expect(MATTER_OPERATIONS.otaApprove).toEqual(['matter.devices.manage']);
    expect(MATTER_OPERATIONS.threadStatus).toEqual(['thread.network.read']);
    expect(MATTER_OPERATIONS.threadDatasetExport).toEqual(['thread.network.manage']);
    expect(MATTER_OPERATIONS.developmentOverrides).toEqual(['matter.devices.manage']);
    expect(MATTER_OPERATIONS.liveDeviceInventory).toEqual(['matter.devices.read']);
    expect(MATTER_OPERATIONS.liveDeviceState).toEqual(['matter.devices.read']);
    expect(MATTER_OPERATIONS.liveThread).toEqual(['thread.network.read']);
    expect(SESSION_ONLY_OPERATIONS).toEqual(['threadDatasetExport']);
    expect(REQUIRES_CONFIRMATION).toEqual(['unlock', 'unbolt', 'power-on']);
    expect(MATTER_PAGE_PERMISSIONS).toEqual(['matter.devices.read', 'thread.network.read']);
  });
});

describe('Matter route permissions', () => {
  it('lists every registered controller and route handler', () => {
    const covered = new Set(ROUTES.map(([controller, handler]) => `${controller.name}.${handler}`));
    const listed = new Set(ROUTES.map(([controller]) => controller));
    expect(REGISTERED.length).toBe(8);
    for (const controller of REGISTERED) {
      expect(listed).toContain(controller);
      const handlers = Object.getOwnPropertyNames(controller.prototype).filter(
        (name) => name !== 'constructor' && Reflect.getMetadata('path', controller.prototype[name]) !== undefined,
      );
      for (const handler of handlers) expect(covered).toContain(`${controller.name}.${handler}`);
    }
    expect(covered.size).toBe(ROUTES.length);
  });

  it.each(ROUTES)('%p.%s requires the keys of %s', (controller, handler, operation) => {
    const required = [...MATTER_OPERATIONS[operation]] as string[];
    expect(guardAllows(controller, handler, required)).toBe(true);
    expect(
      guardAllows(
        controller,
        handler,
        ALL_KEYS.filter((key) => !required.includes(key)),
      ),
    ).toBe(false);
    expect(guardAllows(controller, handler, [PLUGINS_MANAGE, 'resources.update'])).toBe(false);
  });

  it('opens the resource devices only with resources.update and matter.devices.read together', () => {
    const allows = (granted: string[]) => guardAllows(MatterResourceDevicesController, 'list', granted);
    expect(allows(['resources.update', 'matter.devices.read'])).toBe(true);
    expect(allows(['matter.devices.read'])).toBe(false);
    expect(allows(['resources.update'])).toBe(false);
    expect(
      Reflect.getMetadata('attraccess:plugin-resource-id-param', MatterResourceDevicesController.prototype.list),
    ).toBe('id');
  });

  it('keeps status views on read and everything else on manage (D4)', () => {
    const read = ROUTES.filter(([, , operation]) =>
      MATTER_OPERATIONS[operation].some((key) => key === 'matter.devices.read'),
    );
    expect(read.map(([, , operation]) => operation).sort()).toEqual(
      [
        'commandStatus',
        'connectionStatus',
        'deviceOverview',
        'endpointRead',
        'endpointState',
        'fabricStatus',
        'nodeGet',
        'nodeHealth',
        'nodeHistory',
        'nodeList',
        'profileCatalogue',
        'resourceDevices',
      ].sort(),
    );
    for (const [controller, , operation] of ROUTES) {
      if (operation === 'resourceDevices') continue;
      expect(MATTER_OPERATIONS[operation]).toHaveLength(1);
      if (controller === MatterCommissioningController || controller === MatterBluetoothController) continue;
      if (operation === 'directCommand') continue;
      if (!read.some(([, , readOperation]) => readOperation === operation)) {
        expect(MATTER_OPERATIONS[operation]).toEqual(['matter.devices.manage']);
      }
    }
  });

  it('keeps direct commands on the command-direct key alone', () => {
    expect(ROUTES.filter(([, , operation]) => operation === 'directCommand')).toHaveLength(1);
    expect(MATTER_OPERATIONS.directCommand).toEqual(['matter.devices.command-direct']);
  });

  it('keeps commissioning, sharing and removal from the fabric on the commission key alone', () => {
    const commissioning = ROUTES.filter(([controller]) => controller === MatterCommissioningController);
    expect(commissioning.length).toBe(9);
    for (const [, , operation] of commissioning) {
      expect(MATTER_OPERATIONS[operation]).toEqual(['matter.devices.commission']);
    }
  });
});

// A value every stubbed service returns. A denied response must never carry it.
const LEAK = 'LEAK-SENTINEL-inventory-state-credential-setup-payload';
const LIFECYCLE = new Set(['then', 'constructor', 'onModuleInit', 'onModuleDestroy', 'onApplicationBootstrap']);

/** A service stand-in: every property is callable and records the call before returning the sentinel. */
function stub(name: string, calls: string[]): unknown {
  return new Proxy(
    function stubbed() {
      return undefined;
    },
    {
      get: (_target, property) => {
        if (typeof property !== 'string' || LIFECYCLE.has(property) || property.startsWith('before')) return undefined;
        return stub(`${name}.${property}`, calls);
      },
      apply: () => {
        calls.push(name);
        return { secret: LEAK };
      },
    },
  );
}

type Principal = { label: string; allowed: boolean; headers: (required: string[]) => Record<string, string> };

const without = (required: string[]) => ALL_KEYS.filter((key) => !required.includes(key)).concat(PLUGINS_MANAGE);

// Effective permissions of an API token are its scope intersected with the owner's current permissions, as the host's
// session strategy computes them. The harness guard below does the same.
const PRINCIPALS: Principal[] = [
  { label: 'session user with the key', allowed: true, headers: (required) => ({ owner: required.join(',') }) },
  {
    label: 'session user without the key',
    allowed: false,
    headers: (required) => ({ owner: without(required).join(',') }),
  },
  {
    label: 'API token with the key',
    allowed: true,
    headers: (required) => ({ token: 'yes', owner: [...ALL_KEYS, ...HOST_KEYS].join(','), scope: required.join(',') }),
  },
  {
    label: 'API token without the key',
    allowed: false,
    headers: (required) => ({
      token: 'yes',
      owner: [...ALL_KEYS, ...HOST_KEYS].join(','),
      scope: without(required).join(','),
    }),
  },
  {
    label: 'API token whose owner lost the key',
    allowed: false,
    headers: (required) => ({ token: 'yes', owner: without(required).join(','), scope: required.join(',') }),
  },
];

const list = (value: string | undefined) => (value ?? '').split(',').filter(Boolean);

describe('Matter routes over HTTP', () => {
  let app: INestApplication;
  const calls: string[] = [];

  beforeAll(async () => {
    const services: Type[] = [
      MatterSettingsService,
      MatterConnectionService,
      MatterFabricService,
      MatterDeviceReadService,
      MatterEndpointStateService,
      MatterHistoryService,
      MatterLabelService,
      MatterCommissioningService,
      MatterBleService,
      MatterNodeRemovalService,
      MatterNodeSharingService,
      MatterCommandService,
      MatterEndpointReadService,
      MatterBatterySettingsService,
      MatterDeviceOverviewService,
      MatterResourceDevicesService,
    ];
    const moduleRef = await Test.createTestingModule({
      controllers: REGISTERED,
      providers: [
        ...services.map((service) => ({ provide: service, useValue: stub(service.name, calls) })),
        // Every resource is visible: only the permission keys decide here.
        { provide: PLUGIN_RESOURCE_VISIBILITY_HOST, useValue: { canSee: async () => true } },
        // In memory only (no sidecar, no database): the real gate, idle.
        { provide: MatterOperationGate, useValue: new MatterOperationGate() },
      ],
    })
      .overrideGuard(DualAuthGuard)
      .useValue({
        canActivate: (execution: ExecutionContext) => {
          const req = execution.switchToHttp().getRequest<{ headers: Record<string, string>; user?: unknown }>();
          const owner = new Set(list(req.headers['owner']));
          const viaToken = req.headers['token'] === 'yes';
          const effective = viaToken ? list(req.headers['scope']).filter((key) => owner.has(key)) : [...owner];
          req.user = {
            id: 7,
            authenticationMethod: viaToken ? 'api-token' : 'session',
            ...(viaToken ? { apiTokenId: 99 } : {}),
            effectivePermissions: new Set(effective),
          };
          return true;
        },
      })
      .compile();
    moduleRef.useLogger(false);
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    Logger.flush();
  });

  const cases = ROUTES.flatMap(([, , operation, method, path]) =>
    PRINCIPALS.map((principal) => [method.toUpperCase(), path, principal.label, operation, method, principal] as const),
  );

  it.each(cases)('%s %s as %s', async (_verb, path, _label, operation, method, principal) => {
    calls.length = 0;
    const required = [...MATTER_OPERATIONS[operation]] as string[];
    const response = await request(app.getHttpServer())[method](path).set(principal.headers(required)).send({});
    if (principal.allowed) {
      expect([401, 403]).not.toContain(response.status);
      return;
    }
    expect(response.status).toBe(403);
    expect(response.body).toEqual({ statusCode: 403, message: 'Insufficient permissions', error: 'Forbidden' });
    expect(JSON.stringify(response.body)).not.toContain('LEAK-SENTINEL');
    // The deny runs before any service, so no sidecar call and no database read happened.
    expect(calls).toEqual([]);
  });
});
