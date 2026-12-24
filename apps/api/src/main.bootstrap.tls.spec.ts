import { Controller, Get, Logger, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { SubscribeMessage, WebSocketGateway } from '@nestjs/websockets';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { request as httpRequest } from 'http';
import { request as httpsRequest } from 'https';
import type { AddressInfo } from 'net';
import { tmpdir } from 'os';
import { join } from 'path';
import { connect, type DetailedPeerCertificate } from 'tls';
import { X509Certificate } from 'crypto';
import { WebSocket } from 'ws';
import appConfiguration from './config/app.config';
import storageConfiguration from './config/storage.config';
import { DATABASE_LIFECYCLE } from './database/database-lifecycle';
import { migrateDatabaseAtStartup } from './database/postgres/postgres-startup-migrations';
import { bootstrap, startListening } from './main.bootstrap';
import { NpmPluginService } from './plugin-system/npm-plugin.service';
import { PluginService } from './plugin-system/plugin.service';
import { PLUGIN_BOOT_GUARD_FILE, PLUGIN_FAILURES_FILE } from './plugin-system/runtime/boot-guard';
import { SettingsService } from './settings/settings.service';
import { type GeneratedCertificate, generateCertificate, writeTlsFile } from './tls/tls-files.test-fixture';

const mockApplicationUrl = { current: null as string | null };

jest.mock('./logging/process-logging', () => ({
  initializeProcessLogging: jest.fn(() => false),
  withLoggingLifecycle: jest.fn((module) => module),
}));
jest.mock('./plugin-system/license/startup-license', () => ({
  evaluateStartupLicense: jest.fn(async () => ({ valid: true, modules: [] })),
}));
jest.mock('./plugin-system/plugin-migration.service', () => ({
  PluginMigrationService: { runPendingUpMigrationsForAllPlugins: jest.fn() },
}));
jest.mock('./plugin-system/plugin-identity-migration', () => ({
  migratePluginIdentities: jest.fn(),
  loadRecordedLegacyIds: jest.fn(),
}));
jest.mock('./plugin-system/runtime/permission-owners', () => ({
  loadRecordedPermissionOwners: jest.fn(async () => new Map()),
}));
jest.mock('./database/postgres/postgres-startup-migrations', () => ({ migrateDatabaseAtStartup: jest.fn() }));

@Controller('ping')
class PingController {
  @Get()
  ping() {
    return { pong: true };
  }
}

@WebSocketGateway({ path: '/api/echo' })
class EchoGateway {
  @SubscribeMessage('echo')
  echo(_client: unknown, data: unknown) {
    return { event: 'echo', data };
  }
}

@Module({
  imports: [ConfigModule.forRoot({ load: [appConfiguration, storageConfiguration], isGlobal: true })],
  controllers: [PingController],
  providers: [
    EchoGateway,
    { provide: SettingsService, useValue: { getUrl: async () => mockApplicationUrl.current } },
    { provide: DATABASE_LIFECYCLE, useValue: { isInitialized: true, showMigrations: async () => false } },
  ],
})
class MockAppModule {}

jest.mock('./app/app.module', () => ({
  get AppModule() {
    return MockAppModule;
  },
}));

// Generating real keys can take a while on a busy machine.
jest.setTimeout(60_000);

/** The bootstrap with real files, a real plugin folder and real connections; only the database is left out. */
describe('bootstrap with SSL settings', () => {
  const previousEnv = process.env;
  let storage: string;
  let own: GeneratedCertificate;
  let app: NestExpressApplication | undefined;
  let log: jest.SpyInstance;
  let warn: jest.SpyInstance;

  beforeAll(async () => {
    own = await generateCertificate(['access.example', 'localhost']);
  });

  beforeEach(() => {
    storage = mkdtempSync(join(tmpdir(), 'attraccess-bootstrap-tls-'));
    const pluginDirectory = join(storage, 'plugins', 'example');
    mkdirSync(pluginDirectory, { recursive: true });
    writeFileSync(
      join(pluginDirectory, 'plugin.json'),
      JSON.stringify({
        name: 'example',
        version: '1.0.0',
        main: { backend: { directory: 'dist', entryPoint: 'index.js' } },
        attraccessVersion: { min: '2.0.0-0' },
      }),
    );
    process.env = { ...previousEnv, STORAGE_ROOT: storage, MAIN_SECRET_DIR: join(previousEnv.STORAGE_ROOT, 'secrets') };
    // Not taken over from the shell the tests run in.
    for (const name of [
      'PLUGIN_DIR',
      'DISABLE_PLUGINS',
      'SSL_CERT_FILE',
      'SSL_KEY_FILE',
      'SSL_GENERATE_SELF_SIGNED_CERTIFICATES',
    ]) {
      delete process.env[name];
    }
    mockApplicationUrl.current = 'https://access.example';
    log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(NpmPluginService, 'recoverBackups').mockResolvedValue(undefined);
    jest.spyOn(PluginService, 'beginBootGuard');
    jest.mocked(migrateDatabaseAtStartup).mockClear();
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
    PluginService.clearBootGuard();
    jest.restoreAllMocks();
    Logger.detachBuffer();
    process.env = previousEnv;
    rmSync(storage, { recursive: true, force: true });
  });

  const useOwnFiles = (cert = own.cert) => {
    process.env.SSL_CERT_FILE = writeTlsFile(storage, 'fullchain.pem', cert);
    process.env.SSL_KEY_FILE = writeTlsFile(storage, 'privkey.pem', own.key);
  };

  async function start(): Promise<number> {
    const result = await bootstrap();
    app = result.app;
    await app.init();
    PluginService.clearBootGuard();
    await startListening(app, 0, result.globalPrefix, result.nodeEnv);
    return (app.getHttpServer().address() as AddressInfo).port;
  }

  const get = (port: number, request: typeof httpRequest, ca?: string) =>
    new Promise<string>((resolve, reject) => {
      request({ host: '127.0.0.1', port, path: '/api/ping', servername: 'localhost', ca } as object, (response) => {
        let body = '';
        response.on('data', (chunk) => (body += chunk));
        response.on('end', () => resolve(body));
      })
        .on('error', reject)
        .end();
    });

  const peerCertificate = (port: number, ca: string | Buffer) =>
    new Promise<DetailedPeerCertificate>((resolve, reject) => {
      const socket = connect(
        { host: '127.0.0.1', port, servername: 'localhost', ca, allowPartialTrustChain: true },
        () => {
          resolve(socket.getPeerCertificate(true));
          socket.destroy();
        },
      ).on('error', reject);
    });

  const logged = (spy: jest.SpyInstance) => spy.mock.calls.map(([message]) => String(message)).join('\n');

  /** What a start after this one would disable. */
  function pluginsDisabledByNextStart(): string | undefined {
    PluginService.configure({ PLUGIN_DIR: join(storage, 'plugins'), RESTART_BY_EXIT: true });
    PluginService.beginBootGuard();
    return PluginService.pluginQuarantineError('example');
  }

  it("serves the owner's certificate and its chain, for requests and WebSockets on one port", async () => {
    useOwnFiles(`${own.cert}\n${own.ca}`);
    const port = await start();

    await expect(get(port, httpsRequest as typeof httpRequest, own.ca)).resolves.toBe('{"pong":true}');
    // Trusting only the server certificate: with the authority trusted, Node would add the issuer by itself.
    const served = await peerCertificate(port, own.cert);
    expect(served.fingerprint256).toBe(new X509Certificate(own.cert).fingerprint256);
    expect(served.issuerCertificate.fingerprint256).toBe(new X509Certificate(own.ca).fingerprint256);
    await expect(get(port, httpRequest)).rejects.toThrow();

    const socket = new WebSocket(`wss://localhost:${port}/api/echo`, { ca: own.ca });
    const reply = await new Promise<string>((resolve, reject) => {
      socket.on('open', () => socket.send(JSON.stringify({ event: 'echo', data: 'hello' })));
      socket.on('message', (data) => resolve(String(data)));
      socket.on('error', reject);
    });
    socket.terminate();
    expect(JSON.parse(reply)).toEqual({ event: 'echo', data: 'hello' });

    expect(logged(log)).toContain('(https)');
    expect(logged(log)).toContain('Swagger UI available at https://localhost');
    expect(logged(warn)).not.toContain('SSL_CERT_FILE');
  });

  it('only warns when the certificate is for another host', async () => {
    useOwnFiles();
    mockApplicationUrl.current = 'https://other.example';
    const port = await start();
    await expect(get(port, httpsRequest as typeof httpRequest, own.ca)).resolves.toBe('{"pong":true}');
    expect(logged(warn)).toContain('is not valid for other.example');
  });

  it.each([{}, { SSL_KEY_FILE: '', SSL_CERT_FILE: '', SSL_GENERATE_SELF_SIGNED_CERTIFICATES: '' }])(
    'answers http with the settings %j',
    async (env) => {
      Object.assign(process.env, env);
      const port = await start();
      await expect(get(port, httpRequest)).resolves.toBe('{"pong":true}');
      expect(logged(log)).toContain('(http)');
      expect(logged(log)).toContain('Swagger UI available at http://localhost');
    },
  );

  it('stops on a bad file before plugins, database and boot guard are touched, and starts once it is corrected', async () => {
    useOwnFiles();
    const certPath = process.env.SSL_CERT_FILE;
    process.env.SSL_CERT_FILE = join(storage, 'missing.pem');
    const error = await bootstrap().then(
      () => undefined,
      (reason) => reason,
    );

    expect(error?.message).toContain(`SSL_CERT_FILE: the file ${join(storage, 'missing.pem')} does not exist`);
    expect(PluginService.recordBootFailure(error)).toBe(false);
    expect(NpmPluginService.recoverBackups).not.toHaveBeenCalled();
    expect(migrateDatabaseAtStartup).not.toHaveBeenCalled();
    expect(PluginService.beginBootGuard).not.toHaveBeenCalled();
    expect(existsSync(join(storage, 'plugins', PLUGIN_BOOT_GUARD_FILE))).toBe(false);

    process.env.SSL_CERT_FILE = certPath;
    await start();
    expect(PluginService.beginBootGuard).toHaveBeenCalledTimes(1);
    expect(PluginService.getPlugins().map(({ name }) => name)).toEqual(['example']);
    expect(existsSync(join(storage, 'plugins', PLUGIN_FAILURES_FILE))).toBe(false);
  });

  it('serves the same self-signed certificate after a restart', async () => {
    process.env.SSL_GENERATE_SELF_SIGNED_CERTIFICATES = 'true';
    const storedCertificate = () => readFileSync(join(storage, 'access.example.pem'));
    const first = await peerCertificate(await start(), storedCertificate());
    await app?.close();
    const second = await peerCertificate(await start(), storedCertificate());
    expect(first.subjectaltname).toContain('DNS:access.example');
    expect(second.fingerprint256).toBe(first.fingerprint256);
  });

  it('disables no plugin at the next start when the self-signed certificate cannot be stored', async () => {
    process.env.SSL_GENERATE_SELF_SIGNED_CERTIFICATES = 'true';
    mkdirSync(join(storage, 'access.example.key'));
    const error = await bootstrap().then(
      () => undefined,
      (reason) => reason,
    );

    expect((error as NodeJS.ErrnoException)?.syscall).toBe('rename');
    expect(PluginService.beginBootGuard).toHaveBeenCalledTimes(1);
    expect(existsSync(join(storage, 'plugins', PLUGIN_BOOT_GUARD_FILE))).toBe(false);
    expect(PluginService.recordBootFailure(error)).toBe(false);
    expect(pluginsDisabledByNextStart()).toBeUndefined();
  });

  it('keeps the boot guard of an earlier start when this one ran without plugins', async () => {
    process.env.SSL_GENERATE_SELF_SIGNED_CERTIFICATES = 'true';
    process.env.DISABLE_PLUGINS = 'true';
    mkdirSync(join(storage, 'access.example.key'));
    const guard = join(storage, 'plugins', PLUGIN_BOOT_GUARD_FILE);
    writeFileSync(guard, '[]');

    await expect(bootstrap()).rejects.toMatchObject({ syscall: 'rename' });
    expect(existsSync(guard)).toBe(true);
  });

  it('reports the certificate problem even when the boot guard cannot be cleared', async () => {
    process.env.SSL_GENERATE_SELF_SIGNED_CERTIFICATES = 'true';
    mkdirSync(join(storage, 'access.example.key'));
    jest.spyOn(PluginService, 'clearBootGuard').mockImplementationOnce(() => {
      throw new Error('guard');
    });
    await expect(bootstrap()).rejects.toMatchObject({ syscall: 'rename' });
  });
});
