import { INestApplication, ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import supertest from 'supertest';
import { SettingsService } from '../settings/settings.service';
import { LicenseServerSetupController } from './license-server-setup.controller';
import { LicenseServerSetupService, SETUP_CHECK_SPACING_MS } from './license-server-setup.service';
import type { LicenseServerStatusDto } from './license-server-status.dto';
import { LicenseServerSyncService } from './license-server-sync.service';
import { flush, syncHarness, type SyncHarness } from './license-server-sync.test-fixture';

const PATH = '/license-server/first-time-setup';
const FULL_STATUS: LicenseServerStatusDto = {
  enabled: true,
  telemetryEnabled: true,
  serverUrl: 'https://ls.test',
  instanceId: 'inst-1',
  connection: 'unreachable',
  lastSyncAt: null,
  lastError: 'connect ECONNREFUSED 10.0.0.1',
  lastErrorCode: 'unreachable',
  lastErrorAt: '2026-12-23T10:00:00.000Z',
  keyListVersion: 2,
};

describe('the license server during the first-time setup, over HTTP', () => {
  let app: INestApplication;
  let now: number;
  const isFirstTimeSetupAvailable = jest.fn();
  const sync = { getStatus: jest.fn(), syncNow: jest.fn() };

  beforeEach(async () => {
    now = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    isFirstTimeSetupAvailable.mockResolvedValue(true);
    sync.getStatus.mockResolvedValue(FULL_STATUS);
    sync.syncNow.mockResolvedValue(FULL_STATUS);
    const moduleRef = await Test.createTestingModule({
      controllers: [LicenseServerSetupController],
      providers: [
        LicenseServerSetupService,
        { provide: LicenseServerSyncService, useValue: sync },
        { provide: SettingsService, useValue: { isFirstTimeSetupAvailable } },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    jest.restoreAllMocks();
    jest.resetAllMocks();
  });

  const get = () => supertest(app.getHttpServer()).get(PATH);
  const check = () => supertest(app.getHttpServer()).post(`${PATH}/check`);

  it('returns only the switch, the Instance ID and the connection', async () => {
    const expected = { enabled: true, instanceId: 'inst-1', connection: 'unreachable' };
    expect((await get().expect(200)).body).toEqual(expected);
    expect((await check().expect(200)).body).toEqual(expected);
  });

  it('leaves out the Instance ID of an earlier registration while the license server is off', async () => {
    sync.getStatus.mockResolvedValue({ ...FULL_STATUS, enabled: false, connection: 'disabled' });
    expect((await get().expect(200)).body).toEqual({ enabled: false, instanceId: null, connection: 'disabled' });
  });

  it.each([
    ['a retry after a failed registration', 'unreachable', 'unreachable'],
    ['a retry after a timeout', 'timeout', 'unreachable'],
    ['the first registration', null, 'registering'],
    ['a registration the server asked for', 'unauthorized', 'registering'],
  ] as const)('reports %s (last error: %s) as %s', async (_case, lastErrorCode, connection) => {
    sync.getStatus.mockResolvedValue({ ...FULL_STATUS, instanceId: null, connection: 'registering', lastErrorCode });
    expect((await get().expect(200)).body).toEqual({ enabled: true, instanceId: null, connection });
  });

  it('no longer reports a failed registration once the instance has its ID', async () => {
    sync.getStatus.mockResolvedValue({ ...FULL_STATUS, connection: 'registering', lastErrorCode: 'timeout' });
    expect((await get().expect(200)).body).toMatchObject({ instanceId: 'inst-1', connection: 'registering' });
  });

  it('refuses both as soon as an account exists', async () => {
    isFirstTimeSetupAvailable.mockResolvedValue(false);
    await get().expect(403);
    await check().expect(403);
    expect(sync.getStatus).not.toHaveBeenCalled();
    expect(sync.syncNow).not.toHaveBeenCalled();
  });

  it('contacts the license server at most once per 10 seconds, for all callers together', async () => {
    const answers = await Promise.all([check(), check(), check()]);
    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200]);
    now += SETUP_CHECK_SPACING_MS - 1;
    await check().expect(200);
    expect(sync.syncNow).toHaveBeenCalledTimes(1);
    now += 1;
    await check().expect(200);
    expect(sync.syncNow).toHaveBeenCalledTimes(2);
  });

  it('does not start a second contact while a slow one runs', async () => {
    let finish: () => void = () => undefined;
    const started = new Promise<void>((resolve) => {
      sync.syncNow.mockImplementationOnce(() => {
        resolve();
        return new Promise<void>((done) => (finish = done));
      });
    });
    const slow = check().then((answer) => answer.status);
    await started;
    now += 5 * SETUP_CHECK_SPACING_MS;
    await check().expect(200);
    expect(sync.syncNow).toHaveBeenCalledTimes(1);
    finish();
    expect(await slow).toBe(200);
  });

  it('answers with the state when no API node syncs yet', async () => {
    sync.syncNow.mockRejectedValue(new ServiceUnavailableException());
    await check().expect(200);
    sync.syncNow.mockRejectedValue(new Error('database gone'));
    now += SETUP_CHECK_SPACING_MS;
    await check().expect(500);
  });
});

describe('the setup check with the license server switched off', () => {
  let h: SyncHarness;

  beforeEach(() => {
    jest.useFakeTimers();
    h = syncHarness();
  });
  afterEach(async () => {
    await h.shutdown();
    jest.useRealTimers();
  });

  it('makes no request', async () => {
    const sync = h.create({ LICENSE_SERVER_ENABLED: false });
    sync.onApplicationBootstrap();
    const setup = new LicenseServerSetupService(sync, { isFirstTimeSetupAvailable: async () => true } as never);
    await expect(setup.check()).resolves.toEqual({ enabled: false, instanceId: null, connection: 'disabled' });
    await flush();
    expect(h.client.register).not.toHaveBeenCalled();
    expect(h.client.sync).not.toHaveBeenCalled();
  });
});
