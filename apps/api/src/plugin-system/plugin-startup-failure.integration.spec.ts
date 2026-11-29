import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { DynamicModule } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';

import { PluginModule } from './plugin.module';
import { PluginService } from './plugin.service';

/** The plugins' own modules in PluginModule.forRoot().imports: the host modules there need a real host. */
const isPluginModule = (module: unknown) =>
  ((module as DynamicModule).providers ?? []).some((provider) =>
    String((provider as { provide?: unknown }).provide).startsWith('plugin-mqtt-cleanup:'),
  );

describe('a plugin that fails during startup', () => {
  let root: string;
  const apps: TestingModule[] = [];

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'plugin-startup-failure-'));
    PluginModule.configure({ DISABLE_PLUGINS: false });
  });
  afterEach(async () => {
    PluginService.clearBootGuard();
    for (const app of apps.splice(0)) await app.close().catch(() => undefined);
    jest.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  const writePlugin = (name: string, onModuleInit: string, dependencies: string[] = []) => {
    mkdirSync(join(root, name, 'dist'), { recursive: true });
    writeFileSync(
      join(root, name, 'plugin.json'),
      JSON.stringify({
        name,
        version: '1.0.0',
        attraccessVersion: { min: '2.0.0-0' },
        dependencies: dependencies.map((dependency) => ({ name: dependency, version: '^1.0.0', required: true })),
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
    const app = await Test.createTestingModule({ imports: plugins.imports.filter(isPluginModule) }).compile();
    apps.push(app);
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

  it('disables the dependency that failed, not the dependant whose module imports it', async () => {
    writePlugin(
      'core',
      `await null; const error = new Error('core broke'); error.stack = 'Error\\n    at host'; throw error;`,
    );
    writePlugin('addon', '', ['core']);

    const first = await startHost();
    const error = await first.init().catch((failure: unknown) => failure);

    // Attributed by the hook, not by the stack: nothing in it names a plugin.
    expect(error).toMatchObject({ name: 'PluginStartupError', pluginDirectory: 'core' });
    expect(PluginService.recordBootFailure(error)).toBe(true);

    const second = await startHost();
    await expect(second.init()).resolves.toBeDefined();

    expect(statuses()).toEqual({ core: 'error', addon: 'error' });
    expect(PluginService.isPluginQuarantined({ pluginDirectory: 'core' })).toBe(true);
    expect(PluginService.isPluginQuarantined({ pluginDirectory: 'addon' })).toBe(false);
    expect(PluginService.getPluginsWithLoadStatus().find(({ name }) => name === 'addon')?.error).toContain(
      'Required plugin core failed to load',
    );
  });
});
