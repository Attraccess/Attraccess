import { NestFactory, HttpAdapterHost } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { DATABASE_LIFECYCLE } from './database/database-lifecycle';
import { SwaggerModule } from '@nestjs/swagger';
import { Body, Controller, Logger, Post } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { request as httpRequest } from 'http';
import { AddressInfo } from 'net';
import { bootstrap } from './main.bootstrap';
import { SERVER_SETTINGS_DEFAULTS, useServerSettings } from './settings/server-settings';
import { SettingsService } from './settings/settings.service';
import { PluginService } from './plugin-system/plugin.service';
import { PluginModule } from './plugin-system/plugin.module';
import { NpmPluginService } from './plugin-system/npm-plugin.service';
import { PluginMigrationService } from './plugin-system/plugin-migration.service';
import { loadRecordedLegacyIds, migratePluginIdentities } from './plugin-system/plugin-identity-migration';
import { existsSync } from 'fs';
import { readFile, writeFile } from 'fs/promises';
import { createCert } from 'mkcert';
import { initializeProcessLogging } from './logging/process-logging';
import { migrateDatabaseAtStartup } from './database/postgres/postgres-startup-migrations';

jest.mock('./logging/process-logging', () => ({
  initializeProcessLogging: jest.fn(() => ({ log: jest.fn(), error: jest.fn(), warn: jest.fn() })),
  withLoggingLifecycle: jest.fn((module) => module),
}));

jest.mock('./app/app.module', () => ({ AppModule: class AppModule {} }));
jest.mock('./plugin-system/plugin.service', () => ({
  PluginService: {
    configure: jest.fn(),
    setLicenseSnapshot: jest.fn(),
    beginBootGuard: jest.fn(),
    recordBootFailure: jest.fn(),
  },
}));
jest.mock('./plugin-system/license/startup-license', () => ({
  evaluateStartupLicense: jest.fn(async () => ({ valid: true, modules: ['wago'] })),
}));
jest.mock('./plugin-system/plugin.module', () => ({
  PluginModule: {
    configure: jest.fn(),
    resetHostReferences: jest.fn(),
    attributeLifecycleHooks: jest.fn(() => jest.fn()),
  },
}));
jest.mock('./plugin-system/npm-plugin.service', () => ({ NpmPluginService: { recoverBackups: jest.fn() } }));
jest.mock('./plugin-system/plugin-migration.service', () => ({
  PluginMigrationService: { runPendingUpMigrationsForAllPlugins: jest.fn() },
}));
jest.mock('./plugin-system/plugin-identity-migration', () => ({
  migratePluginIdentities: jest.fn(),
  loadRecordedLegacyIds: jest.fn(),
}));
jest.mock('fs', () => {
  const actual = jest.requireActual<typeof import('fs')>('fs');
  return { ...actual, existsSync: jest.fn(actual.existsSync) };
});
jest.mock('./database/postgres/postgres-startup-migrations', () => ({
  migrateDatabaseAtStartup: jest.fn(async () => undefined),
}));
jest.mock('fs/promises', () => ({ readFile: jest.fn(async () => Buffer.from('certificate')), writeFile: jest.fn() }));
jest.mock('mkcert', () => ({
  createCA: jest.fn(async () => ({ key: 'ca-key', cert: 'ca-cert' })),
  createCert: jest.fn(async () => ({ key: 'key', cert: 'cert' })),
}));

// Plugin controllers share the host's HTTP body parser. Echo a configuration
// request to verify that parsing preserves snapshots and draft conflict data.
@Controller('plugin-configuration')
class ConfigurationRequestController {
  @Post(':id/:action')
  receive(@Body() body: object) {
    return body;
  }
}

describe('API bootstrap ordering and configuration', () => {
  const appConfig = {
    PLUGIN_DIR: '/plugins',
    RESTART_BY_EXIT: true,
    DISABLE_PLUGINS: false,
    SSL_GENERATE_SELF_SIGNED_CERTIFICATES: false,
    GLOBAL_PREFIX: 'api',
    MAIN_SECRET: 'test-session-secret',
    VERSION: 'test',
    PORT: 3999,
    NODE_ENV: 'test',
    LOG_LEVELS: ['error', 'warn', 'log'],
  };
  const trustProxyFunction = () =>
    app.set.mock.calls.find(([name]) => name === 'trust proxy')?.[1] as (address: string, hop: number) => boolean;
  const datasource = {
    isInitialized: false,
    initialize: jest.fn(),
    destroy: jest.fn(),
    showMigrations: jest.fn(),
    runMigrations: jest.fn(),
    migrations: [],
  };
  const settings = { getUrl: jest.fn() };
  const config = { get: jest.fn((key: string) => (key === 'app' ? appConfig : { root: '/storage' })) };
  const early = { get: jest.fn(() => config), close: jest.fn(), useLogger: jest.fn() };
  const app = {
    get: jest.fn((token: unknown) => {
      if (token === ConfigService) return config;
      if (token === SettingsService) return settings;
      if (token === DATABASE_LIFECYCLE) return datasource;
      if (token === HttpAdapterHost) return { httpAdapter: {} };
      return {};
    }),
    close: jest.fn(),
    set: jest.fn(),
    useGlobalFilters: jest.fn(),
    use: jest.fn(),
    useBodyParser: jest.fn(),
    enableCors: jest.fn(),
    setGlobalPrefix: jest.fn(),
    useWebSocketAdapter: jest.fn(),
    useGlobalPipes: jest.fn(),
    useGlobalInterceptors: jest.fn(),
  };
  const originalSkip = process.env.SKIP_DATABASE_MIGRATIONS;
  beforeEach(() => {
    jest.clearAllMocks();
    app.close.mockReset().mockImplementation(async () => {
      datasource.isInitialized = false;
    });
    datasource.initialize.mockImplementation(async () => {
      datasource.isInitialized = true;
    });
    datasource.destroy.mockImplementation(async () => {
      datasource.isInitialized = false;
    });
    jest.mocked(existsSync).mockImplementation(jest.requireActual<typeof import('fs')>('fs').existsSync);
    delete process.env.SKIP_DATABASE_MIGRATIONS;
    appConfig.DISABLE_PLUGINS = false;
    appConfig.SSL_GENERATE_SELF_SIGNED_CERTIFICATES = false;
    useServerSettings(SERVER_SETTINGS_DEFAULTS);
    datasource.isInitialized = false;
    datasource.showMigrations.mockResolvedValue(true);
    datasource.runMigrations.mockResolvedValue([]);
    settings.getUrl.mockResolvedValue('https://access.example');
    jest.spyOn(NestFactory, 'createApplicationContext').mockResolvedValue(early as never);
    jest.spyOn(NestFactory, 'create').mockResolvedValue(app as never);
    jest.spyOn(SwaggerModule, 'setup').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    Logger.detachBuffer();
    Logger.flush();
    jest.restoreAllMocks();
    if (originalSkip === undefined) delete process.env.SKIP_DATABASE_MIGRATIONS;
    else process.env.SKIP_DATABASE_MIGRATIONS = originalSkip;
  });

  describe('configuration request bodies (HTTP integration)', () => {
    let httpApp: NestExpressApplication;

    beforeEach(async () => {
      const module = await Test.createTestingModule({
        controllers: [ConfigurationRequestController],
        providers: [
          { provide: ConfigService, useValue: config },
          { provide: SettingsService, useValue: settings },
          { provide: DATABASE_LIFECYCLE, useValue: datasource },
        ],
      }).compile();
      httpApp = module.createNestApplication<NestExpressApplication>({ logger: false });
      jest
        .mocked(NestFactory.create)
        .mockResolvedValueOnce(app as never)
        .mockResolvedValueOnce(httpApp);
      await bootstrap();
      await httpApp.listen(0, '127.0.0.1');
    });

    afterEach(async () => {
      await httpApp?.close();
    });

    it.each([100 * 1024 + 1, 10 * 1024 * 1024])(
      'parses configuration requests of %i bytes',
      async (bytes) => {
        const body = { snapshot: { version: 1, profile: '' } };
        body.snapshot.profile = 'x'.repeat(bytes - Buffer.byteLength(JSON.stringify(body)));
        const response = await request(httpApp.getHttpServer()).post('/api/plugin-configuration/1/validate').send(body);

        expect(response.body).not.toHaveProperty('message', 'request entity too large');
        expect(response.status).toBe(201);
        expect(response.body).toEqual(body);
      },
      20_000,
    );

    it('saves a draft when its snapshot and optimistic concurrency data exceed 100 KiB together', async () => {
      const snapshot = { version: 1, profile: 'x'.repeat(60 * 1024) };
      const body = {
        snapshot,
        metadata: { labels: { point: 'Power meter' } },
        expectedDraft: {
          snapshot: JSON.stringify(snapshot),
          presetProvenance: null,
          updatedAt: '2026-10-03T12:00:00.000Z',
        },
      };
      const response = await request(httpApp.getHttpServer()).post('/api/plugin-configuration/1/draft').send(body);

      expect(response.status).toBe(201);
      expect(response.body).toEqual(body);
    });

    it('keeps parsing small JSON requests', async () => {
      const body = { snapshot: { version: 1, physicalPoints: [], logicalChannels: [] } };
      const response = await request(httpApp.getHttpServer()).post('/api/plugin-configuration/1/validate').send(body);

      expect(response.status).toBe(201);
      expect(response.body).toEqual(body);
    });

    it('still rejects JSON requests exceeding 10 MiB', async () => {
      const response = await request(httpApp.getHttpServer())
        .post('/api/plugin-configuration/1/draft')
        .send({ snapshot: 'x'.repeat(10 * 1024 * 1024) });

      expect(response.status).toBe(413);
      expect(response.body.message).toBe('request entity too large');
    });

    it('still rejects malformed JSON', async () => {
      await request(httpApp.getHttpServer())
        .post('/api/plugin-configuration/1/draft')
        .set('Content-Type', 'application/json')
        .send('{"snapshot":')
        .expect(400);
    });

    it('keeps parsing URL-encoded requests used by SSO callbacks', async () => {
      const body = { SAMLResponse: 'test-response', RelayState: 'test-state' };
      const response = await request(httpApp.getHttpServer())
        .post('/api/plugin-configuration/1/draft')
        .type('form')
        .send(body);

      expect(response.status).toBe(201);
      expect(response.body).toEqual(body);
    });

    // supertest builds its own URL, so the absolute-form target goes out through Node's http client.
    function rawPost(path: string, body: string): Promise<number | undefined> {
      const { port } = httpApp.getHttpServer().address() as AddressInfo;
      return new Promise((resolve, reject) => {
        httpRequest(
          { host: '127.0.0.1', port, path, method: 'POST', headers: { 'content-type': 'application/json' } },
          (res) => {
            res.resume();
            resolve(res.statusCode);
          },
        )
          .on('error', reject)
          .end(body);
      });
    }

    // Malformed JSON shows the guard answers before the body parser reads the request.
    it.each([
      'http:///api/plugin-configuration/1/validate',
      'HTTPS:///api/plugin-configuration/1/validate',
      'http://u@:80/api/plugin-configuration/1/validate',
    ])('answers the host-less absolute-form target %s with a 404', async (path) => {
      await expect(rawPost(path, '{bad')).resolves.toBe(404);
    });

    it('still routes an absolute-form target with a host', async () => {
      await expect(rawPost('http://localhost/api/plugin-configuration/1/validate', '{}')).resolves.toBe(201);
    });
  });

  it('configures plugins and migrates before returning the configured application', async () => {
    const result = await bootstrap();
    expect(result).toMatchObject({
      app,
      globalPrefix: 'api',
      port: 3999,
      nodeEnv: 'test',
      shouldGuardPluginLifecycle: true,
    });
    expect(PluginService.configure).toHaveBeenCalledWith({ PLUGIN_DIR: '/plugins', RESTART_BY_EXIT: true });
    expect(PluginModule.configure).toHaveBeenCalledWith({ DISABLE_PLUGINS: false });
    expect(NpmPluginService.recoverBackups).toHaveBeenCalled();
    expect(PluginService.beginBootGuard).toHaveBeenCalled();
    expect(NestFactory.create).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      expect.objectContaining({ abortOnError: false }),
    );
    expect(NestFactory.create).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      expect.objectContaining({ abortOnError: false }),
    );
    expect(PluginMigrationService.runPendingUpMigrationsForAllPlugins).toHaveBeenCalled();
    const migrationOrder = jest.mocked(PluginMigrationService.runPendingUpMigrationsForAllPlugins).mock
      .invocationCallOrder[0];
    expect(migrationOrder).toBeLessThan(jest.mocked(NestFactory.create).mock.invocationCallOrder[0]);
    // The plugin ids move after the storage migrations wrote the data records, before any plugin code runs.
    const identityOrder = jest.mocked(migratePluginIdentities).mock.invocationCallOrder[0];
    expect(identityOrder).toBeGreaterThan(migrationOrder);
    expect(identityOrder).toBeLessThan(jest.mocked(NestFactory.create).mock.invocationCallOrder[0]);
    // The license decides which plugins load, so it is known before migrations and before AppModule is imported.
    expect(PluginService.setLicenseSnapshot).toHaveBeenCalledWith({ valid: true, modules: ['wago'] });
    const snapshotOrder = jest.mocked(PluginService.setLicenseSnapshot).mock.invocationCallOrder[0];
    expect(snapshotOrder).toBeLessThan(migrationOrder);
    // configure() resets the snapshot, and the boot guard must not record plugins the license keeps out.
    expect(jest.mocked(PluginService.configure).mock.invocationCallOrder[0]).toBeLessThan(snapshotOrder);
    expect(snapshotOrder).toBeLessThan(jest.mocked(PluginService.beginBootGuard).mock.invocationCallOrder[0]);
    // PostgreSQL is reachable and migrated (SQLite import included) before the license read and any plugin migration.
    expect(migrateDatabaseAtStartup).toHaveBeenCalledTimes(1);
    const migrateOrder = jest.mocked(migrateDatabaseAtStartup).mock.invocationCallOrder[0];
    expect(migrateOrder).toBeLessThan(snapshotOrder);
    expect(migrateOrder).toBeLessThan(migrationOrder);
    expect(early.close).toHaveBeenCalled();
    expect(initializeProcessLogging).toHaveBeenCalledTimes(1);
    expect(early.useLogger).toHaveBeenCalledWith(jest.mocked(initializeProcessLogging).mock.results[0].value);
    expect(PluginModule.resetHostReferences).toHaveBeenCalled();
    expect(datasource.initialize).toHaveBeenCalled();
    expect(datasource.runMigrations).toHaveBeenCalled();
    // Follows the setting while the server runs.
    const trust = trustProxyFunction();
    expect(trust('10.0.0.1', 0)).toBe(false);
    useServerSettings({ ...SERVER_SETTINGS_DEFAULTS, trustProxy: '1' });
    expect([trust('10.0.0.1', 0), trust('10.0.0.2', 1)]).toEqual([true, false]);
    // OAuth discovery documents stay at the origin root, outside the API prefix.
    expect(app.setGlobalPrefix).toHaveBeenCalledWith('api', {
      exclude: expect.arrayContaining(['.well-known/oauth-authorization-server']),
    });
    expect(SwaggerModule.setup).toHaveBeenCalledWith('api', app, expect.any(Function));
    // Plugin hooks are attributed on the real application, before main.ts runs app.init().
    expect(PluginModule.attributeLifecycleHooks).toHaveBeenCalledTimes(1);
    expect(PluginModule.attributeLifecycleHooks).toHaveBeenCalledWith(app);
    expect(result.restoreLifecycleHooks).toBe(jest.mocked(PluginModule.attributeLifecycleHooks).mock.results[0].value);
    expect(jest.mocked(PluginModule.attributeLifecycleHooks).mock.invocationCallOrder[0]).toBeGreaterThan(
      jest.mocked(NestFactory.create).mock.invocationCallOrder[1],
    );
  });
  it('honors migration skips and disabled plugins without opening the database', async () => {
    process.env.SKIP_DATABASE_MIGRATIONS = 'true';
    appConfig.DISABLE_PLUGINS = true;
    const result = await bootstrap();
    expect(result.shouldGuardPluginLifecycle).toBe(false);
    expect(PluginService.beginBootGuard).not.toHaveBeenCalled();
    expect(PluginModule.attributeLifecycleHooks).not.toHaveBeenCalled();
    expect(result.restoreLifecycleHooks()).toBeUndefined();
    expect(PluginService.setLicenseSnapshot).not.toHaveBeenCalled();
    // It only compares the main secret then (see postgres-startup-migrations).
    expect(migrateDatabaseAtStartup).toHaveBeenCalledTimes(1);
    expect(PluginMigrationService.runPendingUpMigrationsForAllPlugins).not.toHaveBeenCalled();
    expect(datasource.initialize).not.toHaveBeenCalled();
    expect(datasource.runMigrations).not.toHaveBeenCalled();
    expect(migratePluginIdentities).not.toHaveBeenCalled();
    expect(loadRecordedLegacyIds).not.toHaveBeenCalled();
  });
  it('loads the recorded legacy plugin ids without migrating them when migrations are skipped', async () => {
    process.env.SKIP_DATABASE_MIGRATIONS = 'true';
    await bootstrap();
    expect(PluginMigrationService.runPendingUpMigrationsForAllPlugins).not.toHaveBeenCalled();
    expect(migratePluginIdentities).not.toHaveBeenCalled();
    expect(loadRecordedLegacyIds).toHaveBeenCalledTimes(1);
    // Loaded before AppModule creates the plugin contexts that decrypt with them.
    expect(jest.mocked(loadRecordedLegacyIds).mock.invocationCallOrder[0]).toBeLessThan(
      jest.mocked(NestFactory.create).mock.invocationCallOrder[1],
    );
  });
  it('loads generated TLS files and trusts no proxy when the configured value is invalid', async () => {
    appConfig.SSL_GENERATE_SELF_SIGNED_CERTIFICATES = true;
    useServerSettings({ ...SERVER_SETTINGS_DEFAULTS, trustProxy: 'untrusted nonsense' });
    jest.mocked(existsSync).mockReturnValue(false);
    await bootstrap();
    expect(createCert).toHaveBeenCalledWith(
      expect.objectContaining({ domains: ['127.0.0.1', 'localhost', 'access.example'] }),
    );
    expect(writeFile).toHaveBeenCalledWith('/storage/access.example.key', 'key', { mode: 0o644 });
    expect(readFile).toHaveBeenCalledWith('/storage/access.example.pem');
    expect(NestFactory.create).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ httpsOptions: { cert: Buffer.from('certificate'), key: Buffer.from('certificate') } }),
    );
    expect(trustProxyFunction()('127.0.0.1', 0)).toBe(false);
  });
  it('records migration failures and stops boot before accepting requests', async () => {
    const error = new Error('migration failed');
    datasource.runMigrations.mockRejectedValue(error);
    await expect(bootstrap()).rejects.toThrow('migration failed');
    // main.ts records the failure once, for this and for a failing app.init() alike.
    expect(PluginService.recordBootFailure).not.toHaveBeenCalled();
    expect(app.close).toHaveBeenCalledTimes(2);
    expect(app.setGlobalPrefix).not.toHaveBeenCalled();
  });
  it('preserves the configuration error when configuration cleanup also fails', async () => {
    const error = new Error('configuration failed');
    settings.getUrl.mockRejectedValueOnce(error);
    app.close.mockRejectedValueOnce(new Error('configuration cleanup failed'));
    await expect(bootstrap()).rejects.toBe(error);
    expect(app.close).toHaveBeenCalledTimes(1);
    expect(NestFactory.create).toHaveBeenCalledTimes(1);
  });

  it('releases the database when configuration reads succeed but closure fails', async () => {
    const error = new Error('configuration close failed');
    datasource.isInitialized = true;
    app.close.mockRejectedValueOnce(error);
    await expect(bootstrap()).rejects.toBe(error);
    expect(settings.getUrl).toHaveBeenCalled();
    expect(app.close).toHaveBeenCalledTimes(1);
    expect(datasource.destroy).toHaveBeenCalledTimes(1);
    expect(app.get.mock.invocationCallOrder.at(-1)).toBeLessThan(app.close.mock.invocationCallOrder[0]);
    expect(NestFactory.create).toHaveBeenCalledTimes(1);
  });

  it('preserves the migration error when main application cleanup also fails', async () => {
    const error = new Error('migration failed');
    datasource.isInitialized = true;
    datasource.runMigrations.mockRejectedValueOnce(error);
    app.close
      .mockImplementationOnce(async () => {
        datasource.isInitialized = false;
      })
      .mockRejectedValueOnce(new Error('main cleanup failed'));
    await expect(bootstrap()).rejects.toBe(error);
    expect(app.close).toHaveBeenCalledTimes(2);
    expect(datasource.destroy).toHaveBeenCalledTimes(1);
  });

  it('preserves the startup error when database fallback cleanup also fails', async () => {
    const error = new Error('migration failed');
    datasource.isInitialized = true;
    datasource.runMigrations.mockRejectedValueOnce(error);
    datasource.destroy.mockRejectedValueOnce(new Error('database cleanup failed'));
    app.close
      .mockImplementationOnce(async () => {
        datasource.isInitialized = false;
      })
      .mockRejectedValueOnce(new Error('main cleanup failed'));
    await expect(bootstrap()).rejects.toBe(error);
    expect(datasource.destroy).toHaveBeenCalledTimes(1);
  });
});
