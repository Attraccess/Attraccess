import {
  type CanActivate,
  type ExecutionContext,
  type INestApplication,
  Injectable,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import supertest from 'supertest';
import { DualAuthGuard } from '@attraccess/plugins-backend-sdk';
import { projectAuditRow } from '../audit/recorder/audit-row';
import { AUDIT_RECORDER } from '../audit/recorder/audit-event';
import { SettingsAdministrationService } from './settings-administration.service';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';

@Injectable()
class HeaderAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    request.user = { id: 1, effectivePermissions: new Set(JSON.parse(request.headers['x-test-permissions'] ?? '[]')) };
    return true;
  }
}

describe('the setting for downloading product pictures', () => {
  let app: INestApplication;
  let stored: string | null;
  /** As the settings store: a value is read once and then answered from memory until it is forgotten. */
  let cached: string | null | undefined;
  const audit = { record: jest.fn().mockResolvedValue({ status: 'recorded' }) };
  const store = {
    forget: () => (cached = undefined),
    getPlainSetting: async () => (cached === undefined ? (cached = stored) : cached),
    setPlainSetting: async (_parent: string, _key: string, value: string) => void (cached = stored = value),
  };
  const settings = new SettingsService({} as never, store as never, {} as never);

  beforeEach(async () => {
    [stored, cached] = [null, undefined];
    audit.record.mockClear();
    const moduleRef = await Test.createTestingModule({
      controllers: [SettingsController],
      providers: [
        { provide: SettingsService, useValue: settings },
        SettingsAdministrationService,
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
  afterEach(() => app.close());

  const call = (method: 'get' | 'patch', permissions = ['system.settings.manage']) =>
    supertest(app.getHttpServer())
      [method]('/settings/device-pictures')
      .set('x-test-permissions', JSON.stringify(permissions));

  it('is on until it is turned off, and sees what another instance stored', async () => {
    expect((await call('get')).body).toEqual({ downloadProductPictures: true });
    stored = 'false';
    expect((await call('get')).body).toEqual({ downloadProductPictures: false });
  });

  it('is changed with one entry in the audit log', async () => {
    expect((await call('patch').send({ downloadProductPictures: false })).body).toEqual({
      downloadProductPictures: false,
    });
    expect(stored).toBe('false');
    expect(audit.record).toHaveBeenCalledTimes(1);
    // The audit log takes the entry as it is.
    expect(projectAuditRow(audit.record.mock.calls[0][0])).not.toBeNull();
  });

  it.each(['false', null, 0])('refuses %j', async (downloadProductPictures) => {
    expect((await call('patch').send({ downloadProductPictures })).status).toBe(400);
    expect(stored).toBeNull();
  });

  it('needs the permission for the system settings', async () => {
    expect((await call('get', ['resources.update'])).status).toBe(403);
    expect((await call('patch', ['resources.update']).send({ downloadProductPictures: false })).status).toBe(403);
    expect(stored).toBeNull();
  });
});
