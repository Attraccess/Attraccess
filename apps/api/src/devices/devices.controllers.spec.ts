import { DualAuthGuard } from '@attraccess/plugins-backend-sdk';
import { type ExecutionContext, type INestApplication, RequestMethod, type Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import supertest from 'supertest';
import { ResourceListVisibilityService } from '../resources/visibility/resource-list-visibility.service';
import { CustomDeviceService } from './custom/custom-device.service';
import { CustomDeviceDiscoveryService } from './custom/discovery/custom-device-discovery.service';
import { HttpDeviceController } from './custom/http-device.controller';
import { MqttDeviceController } from './custom/mqtt-device.controller';
import { CustomDeviceTrialService } from './custom/trial/custom-device-trial.service';
import { DeviceDirectoryController } from './directory/device-directory.controller';
import { DeviceDirectoryService } from './directory/device-directory.service';
import { DeviceManagementService } from './directory/device-management.service';
import { ResourceDevicesController } from './directory/resource-devices.controller';
import { ResourceDevicesService } from './directory/resource-devices.service';
import { DeviceSplitNoticeController } from './split-notice/device-split-notice.controller';
import { DEVICE_SPLIT_NOTICE_STORE } from './split-notice/device-split-notice.port';

type Method = 'get' | 'post' | 'put' | 'delete';

const PARAMETERS: Record<string, string> = {
  id: '5f0f1d0e-6f0b-4a53-9a53-0a1b2c3d4e5f',
  provider: 'fake',
  deviceId: 'plug',
  resourceId: '7',
};

/** Every route the controller declares, so one that is added later is checked, too. */
function routesOf(controller: Type): { method: Method; path: string }[] {
  const { prototype } = controller;
  const base = Reflect.getMetadata('path', controller) as string;
  return Object.getOwnPropertyNames(prototype).flatMap((name) => {
    const method = Reflect.getMetadata('method', prototype[name]) as RequestMethod | undefined;
    if (method === undefined) return [];
    const path = `/${base}/${Reflect.getMetadata('path', prototype[name])}`
      .replace(/\/+$/, '')
      .replace(/:(\w+)/g, (_, parameter: string) => PARAMETERS[parameter]);
    return [{ method: RequestMethod[method].toLowerCase() as Method, path }];
  });
}

// In the order of the module: the ones with a path of their own come before `devices/:provider/:deviceId`.
const controllers = [
  HttpDeviceController,
  MqttDeviceController,
  DeviceSplitNoticeController,
  DeviceDirectoryController,
  ResourceDevicesController,
];
const routes = controllers.flatMap(routesOf);

describe('device routes', () => {
  const permissions = new Set<string>();
  const answer = () => jest.fn().mockResolvedValue({});
  const services = {
    devices: { list: answer(), get: answer(), create: answer(), update: answer() },
    trials: { connection: answer(), state: answer(), action: answer(), event: answer() },
    discovery: { discover: answer() },
    directory: { list: answer(), details: answer(), flowsUsing: answer() },
    management: { runAction: answer(), readState: answer(), rename: answer(), remove: answer() },
    resource: { list: answer() },
    splits: { list: jest.fn().mockResolvedValue([]), clear: answer() },
  };
  const calls = () =>
    Object.values(services).flatMap((service) => Object.values(service).flatMap(({ mock }) => mock.calls));
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers,
      providers: [
        { provide: CustomDeviceService, useValue: services.devices },
        { provide: CustomDeviceTrialService, useValue: services.trials },
        { provide: CustomDeviceDiscoveryService, useValue: services.discovery },
        { provide: DeviceDirectoryService, useValue: services.directory },
        { provide: DeviceManagementService, useValue: services.management },
        { provide: ResourceDevicesService, useValue: services.resource },
        { provide: DEVICE_SPLIT_NOTICE_STORE, useValue: services.splits },
        { provide: ResourceListVisibilityService, useValue: { canSee: async () => true } },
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

  it('are all known', () => {
    expect(controllers.map((controller) => routesOf(controller).length)).toEqual([7, 9, 2, 7, 1]);
  });

  it('has the same routes for HTTP and MQTT devices, with events and discovery for MQTT only', () => {
    const paths = (controller: Type) => routesOf(controller).map(({ method, path }) => `${method} ${path}`);
    const http = paths(HttpDeviceController).map((route) => route.replace('/devices/http', ''));
    const mqtt = paths(MqttDeviceController).map((route) => route.replace('/devices/mqtt', ''));
    expect(mqtt.filter((route) => !http.includes(route)).sort()).toEqual(['post /discover', 'post /test/event']);
    expect(http.filter((route) => !mqtt.includes(route))).toEqual([]);
  });

  it('deletes and renames HTTP and MQTT devices through the device pages, like those of every provider', async () => {
    permissions.add('resources.update');
    const server = () => supertest(app.getHttpServer());
    await server().delete(`/devices/http/${PARAMETERS.id}`).expect(204);
    await server().delete(`/devices/mqtt/${PARAMETERS.id}`).expect(204);
    await server().patch(`/devices/http/${PARAMETERS.id}`).send({ name: 'Laser' }).expect(204);
    expect(services.management.remove.mock.calls.map(([device]) => device)).toEqual([
      { provider: 'http', deviceId: PARAMETERS.id },
      { provider: 'mqtt', deviceId: PARAMETERS.id },
    ]);
    expect(services.management.rename).toHaveBeenCalledWith(
      { provider: 'http', deviceId: PARAMETERS.id },
      'Laser',
      expect.anything(),
      permissions,
    );
  });

  it('answers the split notice from its own controller', async () => {
    permissions.add('resources.update');
    const server = () => supertest(app.getHttpServer());
    await server().get('/devices/split-notice').expect(200, { splits: [] });
    await server().delete('/devices/split-notice').expect(204);
    expect(services.splits.clear).toHaveBeenCalledTimes(1);
  });

  it('has no route under /devices/custom any more', async () => {
    permissions.add('resources.update');
    await supertest(app.getHttpServer()).get('/devices/custom').expect(404);
    await supertest(app.getHttpServer()).post('/devices/custom/discover').send({}).expect(404);
  });

  it.each(routes)('$method $path needs resources.update', async ({ method, path }) => {
    const send = () => supertest(app.getHttpServer())[method](path).send({});
    permissions.add('resources.read');
    await send().expect(403);
    expect(calls()).toEqual([]);
    permissions.add('resources.update');
    const { status } = await send();
    expect(status).toBeLessThan(300);
    expect(calls()).toHaveLength(1);
  });
});
