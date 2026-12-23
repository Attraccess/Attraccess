import { AUDIT_RECORDER } from '../audit/recorder/audit-event';
// Regression test for ATT-496: a plugin-supplied REST controller must actually
// mount into the host API. After a plugin loaded successfully, its POST routes
// still 404'd — so this proves a plugin-supplied @Controller (returned from
// register()'s DynamicModule) is reachable end to end.
//
// The core must stay unaware of any concrete plugin, so this builds a synthetic
// throwaway plugin from source, uploads it through the same PluginService path
// production uses, boots a host Nest app, and asserts the route is mounted.
// We do not authenticate: an unauthenticated request to a *mounted* route is
// rejected by an @Auth guard (401/403) or errors (500) — anything but 404.
// A 404 means the controller never mounted, which is the bug.
import 'reflect-metadata';
import { Global, INestApplication, Module } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { build } from 'esbuild';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import request from 'supertest';
import { PluginService } from './plugin.service';
import { PluginModule } from './plugin.module';
import { MqttClientService } from '../mqtt/mqtt-client.service';
import { ServerSettingsService } from '../settings/server-settings.service';
import { MqttServerService } from '../mqtt/servers/mqtt-server.service';
import { createTestDataSource, closeTestDataSource } from '../test-utils/test-database';

let hostDataSource: DataSource;

@Global()
@Module({
  providers: [
    { provide: AUDIT_RECORDER, useValue: { record: jest.fn().mockResolvedValue({ status: 'recorded' }) } },
    { provide: DataSource, useFactory: () => hostDataSource },
  ],
  exports: [AUDIT_RECORDER, DataSource],
})
class HostModule {}

const PLUGIN_NAME = 'demo-routes';

function findRepoRoot(start: string): string {
  let dir = start;
  while (dir !== dirname(dir)) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (pnpm-workspace.yaml) not found');
}

const REPO_ROOT = findRepoRoot(__dirname);
const CACHE_DIR = join(REPO_ROOT, 'node_modules', '.cache', 'att-496-plugin-routes');
const PLUGIN_PATH = join(CACHE_DIR, 'plugins');
const PLUGIN_SRC = join(CACHE_DIR, 'plugin-source.ts');
const ARTIFACT = join(CACHE_DIR, 'index.js');

// Mirror apps/plugins/scripts/esbuild-backend.mjs HOST_SHARED_EXTERNALS so the
// artifact bare-requires the host-shared packages exactly like a shipped one.
const SHARED = [
  '@nestjs/common',
  '@nestjs/core',
  '@nestjs/event-emitter',
  'eventemitter2',
  'typeorm',
  'reflect-metadata',
  '@nestjs/swagger',
  'class-validator',
  'class-transformer',
  '@attraccess/plugins-backend-sdk',
];

// A minimal plugin whose only contribution is a REST controller — the exact
// shape the host must mount. Nothing else about it matters.
const PLUGIN_SOURCE = `
import { Body, Controller, DynamicModule, Get, Post } from '@nestjs/common';

@Controller('demo-devices')
export class DemoDevicesController {
  @Get()
  list(): unknown[] {
    return [];
  }

  @Post()
  create(@Body() body: unknown): { received: unknown } {
    return { received: body };
  }
}

class DemoPluginModule {}

const plugin = {
  register(): DynamicModule {
    return { module: DemoPluginModule, controllers: [DemoDevicesController] };
  },
};

export default plugin;
`;

const PLUGIN_JSON = {
  name: PLUGIN_NAME,
  version: '0.1.0',
  main: {
    frontend: { directory: 'frontend', entryPoint: 'index.mjs' },
    backend: { directory: 'dist', entryPoint: 'index.js' },
  },
  attraccessVersion: { min: '2.0.0-0' },
  // No PLUGIN_STORAGE needed: the controller mounts without touching the DB,
  // so nothing queries during the route-mount assertions below.
  permissions: [],
};

describe('plugin-supplied REST controllers mount into the host API', () => {
  let app: INestApplication;
  let dataSource: DataSource;

  beforeAll(async () => {
    rmSync(CACHE_DIR, { recursive: true, force: true });
    mkdirSync(PLUGIN_PATH, { recursive: true });
    writeFileSync(PLUGIN_SRC, PLUGIN_SOURCE);

    await build({
      entryPoints: [PLUGIN_SRC],
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'es2021',
      outfile: ARTIFACT,
      external: SHARED,
      tsconfigRaw: { compilerOptions: { experimentalDecorators: true, emitDecoratorMetadata: true } },
      logLevel: 'silent',
    });

    jest
      .spyOn(PluginService.prototype as unknown as { restartApp: () => void }, 'restartApp')
      .mockImplementation(() => undefined);
    // The upload path schedules a 1s restart timer that calls process.exit();
    // no-op only that timer so the test process is not killed mid-run.
    const realSetTimeout = global.setTimeout;
    jest.spyOn(global, 'setTimeout').mockImplementation(((
      fn: (...a: unknown[]) => void,
      delay?: number,
      ...rest: unknown[]
    ) => {
      if (delay === 1000) return 0 as unknown as NodeJS.Timeout;
      return realSetTimeout(fn, delay as number, ...rest);
    }) as unknown as typeof setTimeout);

    PluginService.configure({ PLUGIN_DIR: PLUGIN_PATH, RESTART_BY_EXIT: true });

    const { zipFileUpload } = await import('./__test__/make-zip');
    const zip = zipFileUpload({
      'plugin.json': JSON.stringify(PLUGIN_JSON),
      'dist/index.js': readFileSync(ARTIFACT),
      'frontend/index.mjs': 'export default {};',
    });
    await new PluginService().uploadPlugin(zip);

    PluginService.configure({ PLUGIN_DIR: PLUGIN_PATH, RESTART_BY_EXIT: true });
    PluginModule.configure({ DISABLE_PLUGINS: false });

    dataSource = await createTestDataSource({ entities: [], synchronize: true });
    hostDataSource = dataSource;

    const moduleRef = await Test.createTestingModule({
      imports: [EventEmitterModule.forRoot(), HostModule, PluginModule.forRoot()],
    })
      .overrideProvider(ServerSettingsService)
      .useValue({})
      .overrideProvider(MqttClientService)
      .useValue({ subscribe: jest.fn(), unsubscribe: jest.fn(), publish: jest.fn() })
      .overrideProvider(MqttServerService)
      .useValue({ findOne: jest.fn() })
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();
  }, 120000);

  afterAll(async () => {
    if (app) await app.close();
    await closeTestDataSource(dataSource);
    jest.restoreAllMocks();
    rmSync(CACHE_DIR, { recursive: true, force: true });
  });

  it('loads the plugin without a backend load error', () => {
    const loaded = PluginService.getPluginsWithLoadStatus().find((p) => p.name === PLUGIN_NAME);
    expect(loaded).toBeDefined();
    expect((loaded as { loadStatus?: { state?: string } }).loadStatus?.state).not.toBe('error');
  });

  it('mounts GET /demo-devices (not 404)', async () => {
    const res = await request(app.getHttpServer()).get('/demo-devices');
    expect(res.status).not.toBe(404);
  });

  it('mounts POST /demo-devices (not 404)', async () => {
    const res = await request(app.getHttpServer()).post('/demo-devices').send({ ipAddress: '10.0.0.1' });
    expect(res.status).not.toBe(404);
  });
});
