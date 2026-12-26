import type { ExecutionContext, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import supertest from 'supertest';
import { DualAuthGuard } from '@attraccess/plugins-backend-sdk';
import { DeviceReplacementController } from './device-replacement.controller';
import { DeviceReplacementService } from './device-replacement.service';
import { MqttReplacementController } from './mqtt-replacement.controller';
import { MqttReplacementService } from './mqtt-replacement.service';

describe('the routes that replace devices', () => {
  const permissions = new Set<string>();
  const called = jest.fn(async () => ({}));
  const id = '4b8e5c1e-2a0f-4d0c-9d6e-0f6c6e3f7a11';
  const device = '/devices/mqtt/m1/replacement';
  let app: INestApplication;

  beforeAll(async () => {
    const service = {
      overview: called,
      matching: called,
      preview: called,
      apply: called,
      list: called,
      keepBoth: called,
    };
    const moduleRef = await Test.createTestingModule({
      controllers: [MqttReplacementController, DeviceReplacementController],
      providers: [
        { provide: DeviceReplacementService, useValue: service },
        { provide: MqttReplacementService, useValue: service },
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

  it.each([
    ['get', device],
    ['post', device],
    ['post', `${device}/matching`],
    ['post', `${device}/preview`],
    ['get', '/devices/mqtt-replacements'],
    ['post', `/devices/mqtt-replacements/${id}/keep-both`],
  ] as const)('%s %s needs resources.update', async (method, path) => {
    called.mockClear();
    permissions.clear();
    permissions.add('resources.read');
    await supertest(app.getHttpServer())[method](path).send({}).expect(403);
    expect(called).not.toHaveBeenCalled();
    permissions.add('resources.update');
    expect((await supertest(app.getHttpServer())[method](path).send({})).status).toBeLessThan(300);
    expect(called).toHaveBeenCalledTimes(1);
  });
});
