import { ExecutionContext, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DualAuthGuard, EffectivePermissionsGuard } from '@attraccess/plugins-backend-sdk';
import request from 'supertest';
import { ClusterService } from '../../cluster/cluster.service';
import { FakeMqttServerStore } from '../fake-mqtt-server.store';
import type { MqttClientService } from '../mqtt-client.service';
import { MqttServerUpdateChecks } from '../mqtt-server-update-checks';
import { MqttConnectionTestService } from './mqtt-connection-test.service';
import { MqttServerController } from './mqtt-server.controller';
import { MqttClientIds } from '../mqtt-client-ids';
import { MqttServerService } from './mqtt-server.service';
import { MqttServerStatusService } from './mqtt-server-status.service';
import { closedPort } from './mqtt-test-broker.test-fixture';

/** Routes, validation and status codes of the MQTT server API, with the pipe options of main.bootstrap.ts. */
describe('MQTT server API (HTTP)', () => {
  let app: INestApplication;
  let store: FakeMqttServerStore;

  const allow = {
    canActivate: (context: ExecutionContext) => {
      context.switchToHttp().getRequest().user = { id: 1, effectivePermissions: new Set(['resources.update']) };
      return true;
    },
  };

  beforeEach(async () => {
    store = new FakeMqttServerStore();
    await store.createServer({ name: 'Broker', host: '127.0.0.1', port: 1883, password: 'enc:s3cr3t' });
    const servers = new MqttServerService(
      store,
      { encrypt: (value: string) => `enc:${value}`, decryptIfEncrypted: (value: string) => value.slice(4) } as never,
      { mqttServersTotal: { inc: jest.fn(), dec: jest.fn() } } as never,
      { emit: jest.fn() } as never,
      { record: jest.fn() } as never,
      new MqttServerUpdateChecks(),
    );
    const status = new MqttServerStatusService(
      store,
      { connectionStatesInUse: () => ({}) } as unknown as MqttClientService,
      ClusterService.local(),
    );
    status.onModuleInit();
    const clientIds = new MqttClientIds(new ClusterService(null, { instanceName: 'api-1' }));
    const module = await Test.createTestingModule({
      controllers: [MqttServerController],
      providers: [
        { provide: MqttServerService, useValue: servers },
        { provide: MqttServerStatusService, useValue: status },
        { provide: MqttConnectionTestService, useValue: new MqttConnectionTestService(servers, clientIds) },
        { provide: MqttClientIds, useValue: clientIds },
      ],
    })
      .overrideGuard(DualAuthGuard)
      .useValue(allow)
      .overrideGuard(EffectivePermissionsGuard)
      .useValue(allow)
      .compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true, transformOptions: { enableImplicitConversion: true } }),
    );
    await app.init();
  });

  afterEach(() => app?.close());

  const api = () => request(app.getHttpServer());

  it('answers GET /status itself, not as a server with the id "status"', async () => {
    const response = await api().get('/mqtt/servers/status').expect(200);
    expect(response.body).toEqual({ '1': { state: 'not_in_use', since: null, lastError: null } });
  });

  it('names the running API servers', async () => {
    const response = await api().get('/mqtt/servers/running-servers').expect(200);
    expect(response.body).toEqual({ names: ['api-1'] });
  });

  it('stores and answers the client ID of each server', async () => {
    const clientIdsByServer = [{ serverName: 'api-1', clientId: 'one' }];
    await api().put('/mqtt/servers/1').send({ clientIdMode: 'per_server', clientIdsByServer }).expect(200);
    const response = await api().get('/mqtt/servers/1').expect(200);
    expect(response.body).toMatchObject({ clientIdMode: 'per_server', clientId: null, clientIdsByServer });
  });

  it.each([
    ['an unknown mode', { clientIdMode: 'random' }],
    ['a mode that needs an ID without one', { clientIdMode: 'shared' }],
    ['an entry without an ID', { clientIdsByServer: [{ serverName: 'api-1', clientId: ' ' }] }],
    ['a line break in an entry', { clientIdsByServer: [{ serverName: 'api-1', clientId: 'a\nb' }] }],
    ['an ID beyond 255 characters', { clientIdsByServer: [{ serverName: 'api-1', clientId: 'a'.repeat(256) }] }],
  ])('answers 400 for %s', async (_case, body) => {
    await api()
      .put('/mqtt/servers/1')
      .send({ clientIdMode: 'per_server', ...body })
      .expect(400);
  });

  it('says a password is saved without returning it', async () => {
    const response = await api().get('/mqtt/servers/1').expect(200);
    expect(response.body).toMatchObject({ id: 1, hasPassword: true });
    expect(JSON.stringify(response.body)).not.toContain('s3cr3t');
  });

  it('answers a failed test with 200 and ok false', async () => {
    const response = await api()
      .post('/mqtt/servers/test-connection')
      .send({ host: '127.0.0.1', port: await closedPort() })
      .expect(200);
    expect(response.body).toMatchObject({ ok: false, failedStep: 'tcp' });
  });

  it('answers 404 for a saved server that does not exist', async () => {
    await api().post('/mqtt/servers/test-connection').send({ host: '127.0.0.1', port: 1883, serverId: 99 }).expect(404);
  });

  it.each([
    ['port 0', { host: '127.0.0.1', port: 0 }],
    ['port 65536', { host: '127.0.0.1', port: 65536 }],
    ['a server id beyond the integer column', { host: '127.0.0.1', port: 1883, serverId: 2_147_483_648 }],
    ['a line break in the username', { host: '127.0.0.1', port: 1883, username: 'u\r\nFLUSHALL' }],
  ])('answers 400 for %s', async (_case, body) => {
    await api().post('/mqtt/servers/test-connection').send(body).expect(400);
  });

  it('answers 400 for a blank name on create', async () => {
    await api().post('/mqtt/servers').send({ name: '  ', host: 'b.example', port: 1883 }).expect(400);
  });
});
