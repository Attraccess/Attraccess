import { registerPluginServiceFixture } from './plugin.service.plugin-service.test-fixture';
import { Logger } from '@nestjs/common';
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { PluginService } from './plugin.service';
import { PluginUninstallService } from './plugin-uninstall.service';
import { PluginAdministrationService } from './plugin-administration.service';
import { npmPluginDirectory, pluginIdOf } from './runtime/plugin-identity';
import { clearRemovedPlugins, markPluginInstalled, pluginsInstalledInThisProcess } from './runtime/removed-plugins';

/** A plugin with a damaged plugin.json is listed as refused and can be removed. */
describe('PluginService damaged manifests', () => {
  const fixture = registerPluginServiceFixture();
  const { VALID_MANIFEST } = fixture;

  afterEach(() => clearRemovedPlugins());

  function writeRaw(folder: string, content: string) {
    mkdirSync(join(fixture.root, folder), { recursive: true });
    writeFileSync(join(fixture.root, folder, 'plugin.json'), content);
  }

  function expectOnlyRefused(folder: string) {
    expect(PluginService.getPlugins().map((plugin) => plugin.pluginDirectory)).toEqual(['working']);
    const damaged = PluginService.getPluginsWithLoadStatus().find((plugin) => plugin.pluginDirectory === folder);
    expect(damaged).toMatchObject({ name: folder, status: 'error', refused: true, main: {} });
    expect(damaged?.error).toContain(folder);
    expect(logged).toHaveBeenCalledWith(expect.stringMatching(`Error loading plugin ${folder}@`));
    return damaged;
  }

  let logged: jest.SpyInstance;
  beforeEach(() => {
    logged = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    fixture.writePlugin(fixture.root, 'working', VALID_MANIFEST);
  });

  it.each([
    ['is not JSON', '{ "name": '],
    ['is empty', ''],
    ['is null', 'null'],
    ['is a list', '[]'],
    ['is a text', '"plugin"'],
    ['has no main', JSON.stringify({ ...VALID_MANIFEST, main: undefined })],
    ['has a null main', JSON.stringify({ ...VALID_MANIFEST, main: null })],
    ['has a text as main', JSON.stringify({ ...VALID_MANIFEST, main: 'dist' })],
    ['has a list as main', JSON.stringify({ ...VALID_MANIFEST, main: [] })],
    ['has a text as backend', JSON.stringify({ ...VALID_MANIFEST, main: { backend: 'dist' } })],
    [
      'has a number as backend directory',
      JSON.stringify({ ...VALID_MANIFEST, main: { backend: { directory: 1, entryPoint: 'index.js' } } }),
    ],
    [
      'has an object as frontend directory',
      JSON.stringify({ ...VALID_MANIFEST, main: { frontend: { directory: {}, entryPoint: 'index.js' } } }),
    ],
    ['has a number as version', JSON.stringify({ ...VALID_MANIFEST, version: 1 })],
    ['has an object as name', JSON.stringify({ ...VALID_MANIFEST, name: { toString: 1 } })],
  ])('lists a plugin whose plugin.json %s as refused and loads the others', (_name, content) => {
    writeRaw('damaged', content);

    expectOnlyRefused('damaged');
  });

  it('lists a plugin whose plugin.json cannot be read as refused and loads the others', () => {
    mkdirSync(join(fixture.root, 'damaged', 'plugin.json'), { recursive: true });

    expectOnlyRefused('damaged');
  });

  it('never takes the id of the plugin its folder is named after', () => {
    writeRaw(VALID_MANIFEST.name, 'not JSON');

    const damaged = expectOnlyRefused(VALID_MANIFEST.name);

    expect(damaged?.id).not.toBe(pluginIdOf(VALID_MANIFEST.name));
    expect(PluginService.getPlugins()[0].id).toBe(pluginIdOf(VALID_MANIFEST.name));
  });

  it('can be removed', async () => {
    writeRaw('damaged', 'not JSON');
    const damaged = expectOnlyRefused('damaged');
    const ble = { closePluginSessions: jest.fn().mockResolvedValue(undefined) };

    await new PluginUninstallService(ble as never).deletePlugin(damaged?.id ?? '');

    expect(existsSync(join(fixture.root, 'damaged'))).toBe(false);
    expect(existsSync(join(fixture.root, 'working'))).toBe(true);
  });

  it('leaves what is kept for the working plugin of the same name when it is removed', async () => {
    writeRaw(VALID_MANIFEST.name, 'not JSON');
    const damaged = expectOnlyRefused(VALID_MANIFEST.name);
    const uninstaller = new PluginUninstallService({
      closePluginSessions: jest.fn().mockResolvedValue(undefined),
    } as never);
    const cleared = jest.spyOn(uninstaller, 'clearHealthEntries').mockResolvedValue(undefined);
    markPluginInstalled(VALID_MANIFEST.name);

    await uninstaller.deletePlugin(damaged?.id ?? '');

    expect(cleared).not.toHaveBeenCalled();
    expect(pluginsInstalledInThisProcess().has(VALID_MANIFEST.name)).toBe(true);

    await uninstaller.deletePlugin(pluginIdOf(VALID_MANIFEST.name));
    expect(cleared).toHaveBeenCalledWith(VALID_MANIFEST.name);
  });

  it('keeps an npm plugin of the same name installed that was added since the start', async () => {
    writeRaw('demo', 'not JSON');
    const damaged = expectOnlyRefused('demo');
    writeFileSync(
      join(fixture.root, '.npm-plugin-state.json'),
      JSON.stringify([{ name: 'demo', version: '1.0.0', installPath: npmPluginDirectory('demo') }]),
    );
    markPluginInstalled('demo');
    const ble = { closePluginSessions: jest.fn().mockResolvedValue(undefined) };

    await new PluginUninstallService(ble as never).deletePlugin(damaged?.id ?? '');

    expect(pluginsInstalledInThisProcess().has('demo')).toBe(true);
  });

  it('clears the health entries of a damaged npm plugin under its package name', async () => {
    const folder = npmPluginDirectory('@acme/demo');
    const installed = { name: '@acme/demo', version: '1.0.0', installPath: folder };
    writeFileSync(join(fixture.root, '.npm-plugin-state.json'), JSON.stringify([installed]));
    writeRaw(folder, 'not JSON');
    expectOnlyRefused(folder);
    const uninstall = { stopRemovedPlugin: jest.fn(), clearHealthEntries: jest.fn() };
    const administration = Object.assign(Object.create(PluginAdministrationService.prototype), {
      npmPluginService: { listInstalled: () => [installed], removeInstalled: jest.fn() },
      pluginUninstall: uninstall,
      recordPackage: jest.fn(),
    }) as PluginAdministrationService;

    await administration.removeInstalled('@acme/demo');

    expect(uninstall.clearHealthEntries.mock.calls).toEqual([['@acme/demo']]);
  });
});
