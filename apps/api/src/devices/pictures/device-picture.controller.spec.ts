import { DualAuthGuard, type DeviceProviderRegistration } from '@attraccess/plugins-backend-sdk';
import {
  type CanActivate,
  type ExecutionContext,
  type INestApplication,
  Injectable,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import sharp from 'sharp';
import supertest from 'supertest';
import { projectAuditRow } from '../../audit/recorder/audit-row';
import { AUDIT_RECORDER } from '../../audit/recorder/audit-event';
import { SERVER_SETTINGS_DEFAULTS, useServerSettings } from '../../settings/server-settings';
import { DeviceLookupService } from '../directory/device-lookup.service';
import { DeviceProviderRegistry } from '../provider-registry.service';
import { FakeDeviceProvider, plugDescription } from '../testing/fake-device-provider.test-fixture';
import { DevicePictureUploadService } from './device-picture-upload.service';
import { DevicePictureController } from './device-picture.controller';
import { DevicePictureService } from './device-picture.service';
import { testPictures } from './device-picture.test-fixture';

const MANAGER = ['resources.update'];

@Injectable()
class HeaderAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    request.user = { id: 1, effectivePermissions: new Set(JSON.parse(request.headers['x-test-permissions'] ?? '[]')) };
    return true;
  }
}

describe('the picture of a device over HTTP', () => {
  let app: INestApplication;
  let png: Buffer;
  let pictures: ReturnType<typeof testPictures>;
  let registration: DeviceProviderRegistration;
  const audit = { record: jest.fn().mockResolvedValue({ status: 'recorded' }) };

  beforeAll(async () => {
    png = await sharp({ create: { width: 40, height: 20, channels: 3, background: 'red' } })
      .png()
      .toBuffer();
  });
  beforeEach(async () => {
    audit.record.mockClear();
    const registry = new DeviceProviderRegistry();
    registration = registry.register('fake', new FakeDeviceProvider());
    pictures = testPictures(registry);
    const moduleRef = await Test.createTestingModule({
      controllers: [DevicePictureController],
      providers: [
        DevicePictureUploadService,
        DeviceLookupService,
        { provide: DeviceProviderRegistry, useValue: registry },
        { provide: DevicePictureService, useValue: pictures.service },
        { provide: AUDIT_RECORDER, useValue: audit },
      ],
    })
      .overrideGuard(DualAuthGuard)
      .useClass(HeaderAuthGuard)
      .compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });
  afterEach(async () => {
    useServerSettings(SERVER_SETTINGS_DEFAULTS);
    await app.close();
  });

  const call = (method: 'get' | 'put' | 'delete', path: string, permissions = MANAGER) =>
    supertest(app.getHttpServer())[method](`/devices/${path}`).set('x-test-permissions', JSON.stringify(permissions));
  const upload = (content = png, name = 'plug.png', device = 'fake/plug') =>
    call('put', `${device}/picture`).attach('file', content, name);
  const shown = async () => {
    const { body } = await call('get', 'pictures?provider=fake&deviceId=plug');
    return (body.images as { source: string }[]).map(({ source }) => source);
  };
  const recorded = () =>
    audit.record.mock.calls.map(([event]) => {
      // The audit log takes the entry as it is.
      expect(projectAuditRow(event)).not.toBeNull();
      return [event.action, event.details];
    });

  it('needs the permission to change resources', async () => {
    for (const [method, path] of [
      ['get', 'pictures?provider=fake'],
      ['put', 'fake/plug/picture'],
      ['delete', 'fake/plug/picture'],
    ] as const) {
      expect((await call(method, path, ['resources.read'])).status).toBe(403);
    }
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('is uploaded, replaced and removed, each with an entry in the audit log', async () => {
    expect((await upload()).status).toBe(204);
    expect((await upload()).status).toBe(204);
    expect(await shown()).toEqual(['upload']);
    expect((await call('delete', 'fake/plug/picture')).status).toBe(204);
    expect(await shown()).toEqual([]);
    // Nothing is left to remove, so nothing is recorded.
    expect((await call('delete', 'fake/plug/picture')).status).toBe(204);
    const details = { provider: 'fake', deviceId: 'plug', deviceName: 'Laser plug' };
    expect(recorded()).toEqual([
      ['device.picture_uploaded', details],
      ['device.picture_uploaded', details],
      ['device.picture_removed', details],
    ]);
  });

  it('is stored for the device as its provider writes the ID', async () => {
    jest.spyOn(FakeDeviceProvider.prototype, 'describe').mockResolvedValueOnce(plugDescription());
    expect((await upload(png, 'plug.png', 'fake/PLUG')).status).toBe(204);
    expect(await shown()).toEqual(['upload']);
  });

  it.each([
    ['no picture', () => upload(Buffer.from('hello'), 'plug.png'), 400],
    ['another kind of file', () => upload(Buffer.from('hello'), 'plug.txt'), 400],
    ['no file', () => call('put', 'fake/plug/picture'), 400],
    ['too much', () => upload(Buffer.alloc(11 * 1024 * 1024)), 413],
    ['a device there is not', () => upload(png, 'plug.png', 'fake/nothing'), 404],
    ['a provider that is missing', () => upload(png, 'plug.png', 'nobody/plug'), 502],
  ])('is refused for %s', async (_what, attempt, status) => {
    expect((await attempt()).status).toBe(status);
    expect(audit.record).not.toHaveBeenCalled();
    expect(await shown()).toEqual([]);
  });

  it('follows a changed upload limit without a restart', async () => {
    useServerSettings({ ...SERVER_SETTINGS_DEFAULTS, maxFileSizeBytes: png.length - 1 });
    expect((await upload()).status).toBe(413);
    useServerSettings({ ...SERVER_SETTINGS_DEFAULTS, maxFileSizeBytes: png.length });
    expect((await upload()).status).toBe(204);
  });

  it('can be removed while the provider is gone', async () => {
    await upload();
    registration.unregister();
    expect((await call('delete', 'fake/plug/picture')).status).toBe(204);
    expect(await shown()).toEqual([]);
  });

  it('is asked for with a provider', async () => {
    expect((await call('get', 'pictures')).status).toBe(400);
  });
});
