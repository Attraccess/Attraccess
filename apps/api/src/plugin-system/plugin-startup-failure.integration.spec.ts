import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Test } from '@nestjs/testing';

import { PluginModule } from './plugin.module';
import { PluginService } from './plugin.service';

/** Everything before the plugin modules in PluginModule.forRoot().imports; those need a real host. */
const HOST_IMPORT_COUNT = 4;

describe('a plugin that fails during startup', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'plugin-startup-failure-'));
    PluginModule.configure({ DISABLE_PLUGINS: false });
  });
  afterEach(() => {
    jest.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  const writePlugin = (name: string, onModuleInit: string) => {
    mkdirSync(join(root, name, 'dist'), { recursive: true });
    writeFileSync(
      join(root, name, 'plugin.json'),
      JSON.stringify({
        name,
        version: '1.0.0',
        attraccessVersion: { min: '2.0.0-0' },
        main: { backend: { directory: 'dist', entryPoint: 'index.js' } },
      }),
    );
    writeFileSync(
      join(root, name, 'dist', 'index.js'),
      `
        class RuntimeService {
          async onModuleInit() { ${onModuleInit} }
        }
        class FixtureModule {}
        exports.default = { register: () => ({ module: FixtureModule, providers: [RuntimeService] }) };
      `,
    );
  };

  /** One start of the host, up to and including app.init(), as main.ts and main.bootstrap.ts run it. */
  const startHost = async () => {
    PluginService.configure({ PLUGIN_DIR: root, RESTART_BY_EXIT: true });
    PluginService.beginBootGuard();
    const plugins = PluginModule.forRoot();
    const app = await Test.createTestingModule({ imports: plugins.imports.slice(HOST_IMPORT_COUNT) }).compile();
    PluginModule.attributeLifecycleHooks(app);
    return app;
  };

  const statuses = () =>
    Object.fromEntries(PluginService.getPluginsWithLoadStatus().map(({ name, status }) => [name, status]));

  it('is the only one disabled, and the next start comes up without it', async () => {
    // The error has no frame of the plugin, like one from a host service the plugin awaited.
    writePlugin(
      'broken',
      `await null; const error = new Error('MQTT server 1 not found'); error.stack = 'Error\\n    at host'; throw error;`,
    );
    writePlugin('healthy', '');

    const first = await startHost();
    const error = await first.init().catch((failure: unknown) => failure);

    expect(PluginService.recordBootFailure(error)).toBe(true);

    const second = await startHost();
    await expect(second.init()).resolves.toBeDefined();

    expect(statuses()).toEqual({ broken: 'error', healthy: 'loaded' });
    expect(PluginService.getPluginsWithLoadStatus().find(({ name }) => name === 'broken')?.error).toBe(
      'Disabled because it failed during startup (onModuleInit in RuntimeService): MQTT server 1 not found',
    );
  });
});
