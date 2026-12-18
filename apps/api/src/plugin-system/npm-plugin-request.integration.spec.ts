import { PluginAdministrationService } from './plugin-administration.service';
import { PluginUninstallService } from './plugin-uninstall.service';
import { PluginDataService } from './plugin-data.service';
import { AUDIT_RECORDER } from '../audit/recorder/audit-event';
import { ExecutionContext, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { DualAuthGuard, EffectivePermissionsGuard } from '@attraccess/plugins-backend-sdk';
import { PluginController } from './plugin.controller';
import { NpmPluginService } from './npm-plugin.service';
import { PluginService } from './plugin.service';
import { DEFAULT_PLUGIN_UPDATE_POLICY, patchUpdatePolicy } from './npm/update-policy';
import { PluginBleService } from './ble/plugin-ble.service';
import { PluginReadersService } from './readers/plugin-readers.service';
import { PLUGIN_DATA_STORE, type PluginDataRecord, type PluginDataStore } from './persistence/plugin-data-store.port';
import { PluginMigrationService } from './plugin-migration.service';
import { pluginIdOf } from './runtime/plugin-identity';
import { clearRemovedPlugins } from './runtime/removed-plugins';

describe('npm plugin request DTOs (HTTP integration)', () => {
  let app: INestApplication;
  const npmPluginService = {
    addRegistry: jest.fn(),
    install: jest.fn(),
    listInstalled: jest.fn(),
    replaceInstalled: jest.fn(),
    updateVersionPolicy: jest.fn(),
    setUpdatePolicy: jest.fn(),
    removeInstalled: jest.fn(),
    removalPlan: jest.fn(),
    findInstalledByPluginId: jest.fn(),
  };
  const readers = { deleteAllForPlugin: jest.fn() };
  const ble = { deleteAllForPlugin: jest.fn(), closePluginSessions: jest.fn() };
  /** The host's plugin data records, in memory. */
  const dataRecords: PluginDataRecord[] = [];
  const dataStore: jest.Mocked<PluginDataStore> = {
    listRecords: jest.fn(async () => [...dataRecords]),
    findRecord: jest.fn(async (name) => dataRecords.find((record) => record.pluginName === name) ?? null),
    recordLegacyIds: jest.fn(),
    moveIdentity: jest.fn(),
    countRowsByPluginId: jest.fn(async () => new Map([[pluginIdOf('demo'), { readers: 1, bleEndpoints: 0 }]])),
    dropRecordedStorage: jest.fn(async () => ({ dropped: ['plugin_demo_items'], skipped: [] })),
    deleteRecord: jest.fn(async () => undefined),
  };
  const pluginManager = {
    id: 1,
    jwtTokenId: 'test-token',
    authenticationMethod: 'session',
    effectivePermissions: new Set(['system.plugins.manage']),
  };
  // Mocked so a restart request never exits the test process.
  const requestRestart = jest.fn();

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [PluginController],
      providers: [
        { provide: PluginService, useValue: { requestRestart } },
        { provide: NpmPluginService, useValue: npmPluginService },
        { provide: AUDIT_RECORDER, useValue: { record: jest.fn() } },
        PluginAdministrationService,
        { provide: PluginBleService, useValue: ble },
        { provide: PluginReadersService, useValue: readers },
        { provide: PLUGIN_DATA_STORE, useValue: dataStore },
        PluginUninstallService,
        PluginDataService,
        DualAuthGuard,
        EffectivePermissionsGuard,
      ],
    })
      .overrideGuard(DualAuthGuard)
      .useValue({
        canActivate(context: ExecutionContext) {
          context.switchToHttp().getRequest().user = pluginManager;
          return true;
        },
      })
      .compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    pluginManager.effectivePermissions = new Set(['system.plugins.manage']);
    npmPluginService.addRegistry.mockResolvedValue({ id: 'private', name: 'Private', url: 'https://registry.example' });
    npmPluginService.install.mockResolvedValue({ name: 'example', state: 'active' });
    npmPluginService.listInstalled.mockReturnValue([{ name: 'example', requestedSpec: '^1.0.0' }]);
    npmPluginService.replaceInstalled.mockResolvedValue({ name: 'example', state: 'active' });
    npmPluginService.updateVersionPolicy.mockResolvedValue({ name: 'example' });
  });

  it.each([
    ['next', true, 'next'],
    ['latest', true, undefined],
    ['next', false, undefined],
  ])(
    'on a %s host with followHostChannel %s records %s for a marketplace install',
    async (channel, follow, recorded) => {
      const previous = process.env.ATTRACCESS_PLUGIN_CHANNEL;
      process.env.ATTRACCESS_PLUGIN_CHANNEL = channel;
      try {
        await request(app.getHttpServer())
          .post('/api/plugins/npm/example/versions/1.2.3')
          .send({ followHostChannel: follow })
          .expect(201);
        expect(npmPluginService.install).toHaveBeenCalledWith(
          'example',
          '1.2.3',
          undefined,
          expect.any(Object),
          undefined,
          recorded,
        );
      } finally {
        if (previous === undefined) delete process.env.ATTRACCESS_PLUGIN_CHANNEL;
        else process.env.ATTRACCESS_PLUGIN_CHANNEL = previous;
      }
    },
  );

  describe('POST /plugins/update-policy', () => {
    const post = (body: object) => request(app.getHttpServer()).post('/api/plugins/update-policy').send(body);
    const schedule = { weekdays: [1, 5], startMinute: 120, durationMinutes: 120 };

    beforeEach(() => {
      // The real validation behind the real pipe.
      npmPluginService.setUpdatePolicy.mockImplementation(async (patch: unknown) =>
        patchUpdatePolicy(DEFAULT_PLUGIN_UPDATE_POLICY, patch),
      );
    });

    it('accepts and returns the policy shape', async () => {
      const response = await post({ automaticUpdates: true, mode: 'patch', schedule }).expect(201);
      expect(response.body).toEqual({
        ...DEFAULT_PLUGIN_UPDATE_POLICY,
        automaticUpdates: true,
        mode: 'patch',
        schedule,
        serverTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
    });

    it('accepts a time zone of an older client and ignores it, whatever it is', async () => {
      for (const timeZone of ['Europe/Berlin', 'Mars/Olympus', '+01:00', null]) {
        const response = await post({ automaticUpdates: true, schedule: { ...schedule, timeZone } }).expect(201);
        expect(response.body.schedule).toEqual(schedule);
      }
    });

    it.each([
      ['switching on without a weekday', { automaticUpdates: true }],
      ['switching on with an empty list', { automaticUpdates: true, schedule: { ...schedule, weekdays: [] } }],
      ['a weekday out of range', { schedule: { weekdays: [0] } }],
      ['a start past the day', { schedule: { startMinute: 1440 } }],
      ['a negative start', { schedule: { startMinute: -1 } }],
      ['no duration', { schedule: { durationMinutes: 0 } }],
      ['a duration over a day', { schedule: { durationMinutes: 1441 } }],
      ['a fractional duration', { schedule: { durationMinutes: 1.5 } }],
      ['the string "false" for the switch', { automaticUpdates: 'false' }],
      ['the string "true" for the switch', { automaticUpdates: 'true', schedule }],
      ['off as step limit', { mode: 'off' }],
      ['the earlier shape', { maintenanceWindow: { startMinute: 0, durationMinutes: 60 } }],
      ['an unknown schedule field', { schedule: { cron: '* * * * *' } }],
    ])('answers 400 for %s', async (_label, body) => {
      await post(body).expect(400);
    });

    it('needs system.plugins.manage', async () => {
      const granted = pluginManager.effectivePermissions;
      pluginManager.effectivePermissions = new Set(['system.settings.manage']);
      try {
        await post({ automaticUpdates: false }).expect(403);
        expect(npmPluginService.setUpdatePolicy).not.toHaveBeenCalled();
      } finally {
        pluginManager.effectivePermissions = granted;
      }
    });
  });

  it('preserves valid request properties through the global whitelist', async () => {
    await request(app.getHttpServer())
      .post('/api/plugins/registries')
      .send({ name: 'Private', url: 'https://registry.example', token: 'secret' })
      .expect(201);
    expect(npmPluginService.addRegistry).toHaveBeenCalledWith({
      name: 'Private',
      url: 'https://registry.example',
      token: 'secret',
    });

    await request(app.getHttpServer())
      .post('/api/plugins/npm/example/versions/1.2.3')
      .send({ registryId: 'private', planToken: 'confirmed-dependency-plan' })
      .expect(201);
    expect(npmPluginService.install).toHaveBeenCalledWith(
      'example',
      '1.2.3',
      'private',
      expect.any(Object),
      'confirmed-dependency-plan',
      undefined,
    );

    await request(app.getHttpServer())
      .post('/api/plugins/installed/example/update-policy')
      .send({ requestedSpec: '^1.2.0', updateOverride: 'minor' })
      .expect(201);
    expect(npmPluginService.updateVersionPolicy).toHaveBeenCalledWith('example', '^1.2.0', 'minor');

    await request(app.getHttpServer())
      .post('/api/plugins/installed/example/versions/1.2.3')
      .send({
        approvedPermissionAdditions: ['resources.read'],
        approvedMajorVersion: true,
        planToken: 'confirmed-update-plan',
      })
      .expect(201);
    expect(npmPluginService.replaceInstalled).toHaveBeenCalledWith(
      'example',
      '1.2.3',
      ['resources.read'],
      true,
      expect.any(Object),
      'confirmed-update-plan',
    );
  });

  it.each(['true', 'false'])('rejects string major-version approval %s', async (approvedMajorVersion) => {
    await request(app.getHttpServer())
      .post('/api/plugins/installed/example/versions/2.0.0')
      .send({ approvedMajorVersion })
      .expect(400);

    expect(npmPluginService.replaceInstalled).not.toHaveBeenCalled();
  });

  describe('removing a plugin with its data or without', () => {
    const demo = { id: pluginIdOf('demo'), name: 'demo', version: '1.0.0', pluginDirectory: 'npm-ZGVtbw' };
    const demoPackage = { name: 'demo', version: '1.0.0', installPath: 'npm-ZGVtbw', requestedSpec: '1.0.0' };
    const demoRecord = (protection: PluginDataRecord['protection'] = null): PluginDataRecord => ({
      pluginName: 'demo',
      namespace: 'demo',
      legacyNamespace: null,
      tables: ['plugin_demo_items'],
      storageRecorded: true,
      protection,
      legacyPluginIds: [],
    });
    const server = () => request(app.getHttpServer());
    const dataDeleted = () => readers.deleteAllForPlugin.mock.calls.length > 0;
    // An empty plugin folder: the plugin ids are read from the folders' npm state too.
    let pluginPath: string;
    const previousPluginPath = PluginService.PLUGIN_PATH;

    beforeAll(() => {
      pluginPath = mkdtempSync(join(tmpdir(), 'plugin-data-http-'));
      PluginService.PLUGIN_PATH = pluginPath;
    });

    afterAll(() => {
      PluginService.PLUGIN_PATH = previousPluginPath;
      rmSync(pluginPath, { recursive: true, force: true });
    });

    beforeEach(() => {
      dataRecords.splice(0, dataRecords.length, demoRecord());
      jest.spyOn(PluginService, 'getDiscoveredPlugins').mockReturnValue([demo] as never);
      jest.spyOn(PluginMigrationService, 'hasCommittedStorage').mockResolvedValue(false);
      npmPluginService.listInstalled.mockReturnValue([demoPackage]);
      npmPluginService.findInstalledByPluginId.mockReturnValue(demoPackage);
      npmPluginService.removalPlan.mockReturnValue([demoPackage]);
      npmPluginService.removeInstalled.mockResolvedValue(undefined);
    });

    afterEach(() => {
      jest.restoreAllMocks();
      clearRemovedPlugins();
    });

    describe.each([
      ['DELETE /plugins/installed/:packageName', '/api/plugins/installed/demo'],
      ['DELETE /plugins/:pluginId', `/api/plugins/${pluginIdOf('demo')}`],
    ])('%s', (_route, path) => {
      it.each([['?deleteData=false'], ['?deleteData=0'], ['']])('keeps the data with %s', async (query) => {
        await server().delete(`${path}${query}`).expect(200);

        expect(npmPluginService.removeInstalled).toHaveBeenCalledWith('demo');
        expect(dataDeleted()).toBe(false);
        expect(dataStore.dropRecordedStorage).not.toHaveBeenCalled();
      });

      it('deletes the data with deleteData=true', async () => {
        const response = await server().delete(`${path}?deleteData=true`).expect(200);

        expect(response.body).toEqual({ ok: true, dataDeletionIncomplete: [] });
        expect(dataStore.dropRecordedStorage).toHaveBeenCalledWith('demo', expect.any(Function));
        expect(readers.deleteAllForPlugin).toHaveBeenCalledWith(pluginIdOf('demo'));
      });

      it('refuses to delete protected data without the typed plugin name, before anything is removed', async () => {
        dataRecords.splice(0, 1, demoRecord({ reason: { en: 'Devices leave.', de: 'Geräte gehen.' } }));

        await server().delete(`${path}?deleteData=true`).expect(400);
        await server().delete(`${path}?deleteData=true&confirmation=Demo`).expect(400);
        expect(npmPluginService.removeInstalled).not.toHaveBeenCalled();

        await server().delete(`${path}?deleteData=true&confirmation=demo`).expect(200);
        expect(dataStore.dropRecordedStorage).toHaveBeenCalled();
      });
    });

    describe('POST /plugins/installed/:packageName/remove', () => {
      it('keeps the data with deleteData false and deletes it with true', async () => {
        await server().post('/api/plugins/installed/demo/remove').send({ deleteData: false }).expect(201);
        expect(dataDeleted()).toBe(false);

        await server().post('/api/plugins/installed/demo/remove').send({ deleteData: true }).expect(201);
        expect(dataDeleted()).toBe(true);
      });

      it.each(['false', 'true'])('answers 400 for the string "%s"', async (deleteData) => {
        await server().post('/api/plugins/installed/demo/remove').send({ deleteData }).expect(400);

        expect(npmPluginService.removeInstalled).not.toHaveBeenCalled();
      });
    });

    it.each([
      ['GET /plugins/removed-data', () => server().get('/api/plugins/removed-data')],
      ['POST /plugins/removed-data/:pluginId/delete', () => server().post(`/api/plugins/removed-data/x/delete`)],
      ['GET /plugins/:pluginId/data', () => server().get(`/api/plugins/${pluginIdOf('demo')}/data`)],
      ['DELETE /plugins/:pluginId', () => server().delete(`/api/plugins/${pluginIdOf('demo')}?deleteData=true`)],
    ])('%s needs system.plugins.manage', async (_route, call) => {
      pluginManager.effectivePermissions = new Set(['system.plugins.read']);

      await call().expect(403);

      expect(dataDeleted()).toBe(false);
      expect(dataStore.listRecords).not.toHaveBeenCalled();
    });

    it('lists the data of a removed plugin without what deleting it covers', async () => {
      jest.spyOn(PluginService, 'getDiscoveredPlugins').mockReturnValue([]);

      const response = await server().get('/api/plugins/removed-data').expect(200);

      expect(response.body).toEqual([
        {
          pluginName: 'demo',
          pluginId: pluginIdOf('demo'),
          installed: false,
          tables: ['plugin_demo_items'],
          readers: 1,
          bleEndpoints: 0,
          hasData: true,
          protected: false,
          protectionReason: null,
          storageUnknown: false,
        },
      ]);
    });
  });

  describe('POST /plugins/restart', () => {
    it('refuses a user without system.plugins.manage and does not restart', async () => {
      pluginManager.effectivePermissions = new Set(['system.plugins.read']);

      await request(app.getHttpServer()).post('/api/plugins/restart').expect(403);

      expect(requestRestart).not.toHaveBeenCalled();
    });

    it('restarts the API for a user with system.plugins.manage', async () => {
      const response = await request(app.getHttpServer()).post('/api/plugins/restart').expect(201);

      expect(response.body).toEqual({ ok: true });
      expect(requestRestart).toHaveBeenCalledTimes(1);
    });
  });
});
