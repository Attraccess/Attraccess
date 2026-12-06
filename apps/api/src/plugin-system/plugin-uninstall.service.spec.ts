import { registerPluginServiceFixture } from './plugin.service.plugin-service.test-fixture';
import { NotFoundException } from '@nestjs/common';
import { existsSync } from 'fs';
import { join } from 'path';
import { PluginService } from './plugin.service';
import { isPluginRestartRequired } from './runtime/restart-required';
import { isPluginRemoved, markPluginInstalled, pluginsInstalledInThisProcess } from './runtime/removed-plugins';
import { PluginUninstallService } from './plugin-uninstall.service';
import { compilePluginStorage } from './plugin-storage/storage-schema';
import { assertNamespaceUnclaimed, claimStorageNames } from './plugin-storage/storage-registry';

describe('PluginUninstallService', () => {
  const fixture = registerPluginServiceFixture();

  const bleEndpoints = {
    deleteAllForPlugin: jest.fn().mockResolvedValue(undefined),
    closePluginSessions: jest.fn().mockResolvedValue(undefined),
  };
  const uninstaller = () => new PluginUninstallService(bleEndpoints as never);

  function writeDeletablePlugin(withStorage = false) {
    fixture.writePlugin(fixture.root, 'delete-me', {
      name: 'delete-me',
      version: '1.0.0',
      main: { backend: { directory: 'dist', entryPoint: 'index.js' } },
      attraccessVersion: { min: '2.0.0-0' },
      permissions: withStorage ? ['PLUGIN_STORAGE'] : [],
    });
    const [plugin] = PluginService.getPlugins();
    return plugin;
  }

  it('throws when the plugin id is unknown', async () => {
    await expect(uninstaller().deletePlugin('nope')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('removes only the files of a plugin with storage: its BLE endpoints stay, and so its tables and readers', async () => {
    const plugin = writeDeletablePlugin(true);

    await uninstaller().deletePlugin(plugin.id);

    // Its data goes only when the administrator asks for it, through PluginDataService (which this service has no
    // access to): the uninstall itself deletes no endpoint.
    expect(bleEndpoints.deleteAllForPlugin).not.toHaveBeenCalled();
    expect(existsSync(join(fixture.root, 'delete-me'))).toBe(false);
    expect(isPluginRestartRequired()).toBe(true);
  });

  it('undoes an install of the plugin earlier in this process, so its data counts as a removed plugin’s', async () => {
    const plugin = writeDeletablePlugin();
    markPluginInstalled('delete-me');

    await uninstaller().deletePlugin(plugin.id);

    expect(pluginsInstalledInThisProcess().has('delete-me')).toBe(false);
  });

  it('refuses the reader and BLE calls of the removed plugin and ends its BLE sessions', async () => {
    const plugin = writeDeletablePlugin();

    await uninstaller().deletePlugin(plugin.id);

    expect(isPluginRemoved(plugin.id)).toBe(true);
    expect(bleEndpoints.closePluginSessions).toHaveBeenCalledWith(plugin.id, 'shutdown');
  });

  it('stops a removed npm plugin: refuses its reader and BLE calls and ends its open BLE sessions', async () => {
    const closePluginSessions = jest.fn().mockResolvedValue(undefined);
    const service = new PluginUninstallService({ ...bleEndpoints, closePluginSessions } as never);

    await service.stopRemovedPlugin('npm-plugin');

    expect(isPluginRemoved('npm-plugin')).toBe(true);
    expect(closePluginSessions).toHaveBeenCalledWith('npm-plugin', 'shutdown');
  });

  describe('health entries', () => {
    const entry = (id: number, identifier: string, source = 'plugin') => ({
      id,
      resourceId: 5,
      identifier,
      source,
      status: 'unhealthy',
    });
    const healthWith = (entries: ReturnType<typeof entry>[]) => ({
      listBySourceAndPrefix: jest.fn().mockResolvedValue(entries),
      clearEntry: jest.fn().mockResolvedValue(undefined),
    });
    const uninstallerWith = (health: unknown) =>
      new PluginUninstallService(
        bleEndpoints as never,
        {
          get: () => health,
        } as never,
      );

    it('clears the health entries of the plugin through the clear path', async () => {
      const plugin = writeDeletablePlugin();
      const health = healthWith([
        entry(1, 'plugin:delete-me:lock-1-motor'),
        // a manual entry that merely looks like one of the plugin's is left alone
        entry(2, 'plugin:delete-me:lock-2-motor', 'manual'),
      ]);

      await uninstallerWith(health).deletePlugin(plugin.id);

      expect(health.listBySourceAndPrefix).toHaveBeenCalledWith('plugin', 'plugin:delete-me:');
      expect(health.clearEntry).toHaveBeenCalledTimes(1);
      expect(health.clearEntry).toHaveBeenCalledWith(5, 1, expect.anything());
      expect(existsSync(join(fixture.root, 'delete-me'))).toBe(false);
    });

    it('still uninstalls when clearing the health entries fails', async () => {
      const plugin = writeDeletablePlugin();
      const health = healthWith([entry(1, 'plugin:delete-me:a')]);
      health.clearEntry.mockRejectedValue(new Error('db locked'));

      await uninstallerWith(health).deletePlugin(plugin.id);

      expect(existsSync(join(fixture.root, 'delete-me'))).toBe(false);
    });
  });

  it('removes the plugin folder and marks a restart as required without restarting', async () => {
    const plugin = writeDeletablePlugin();
    PluginService.quarantinePlugin(plugin, new Error('prior crash'));

    await uninstaller().deletePlugin(plugin.id);

    expect(existsSync(join(fixture.root, 'delete-me'))).toBe(false);
    expect(PluginService.isPluginQuarantined(plugin)).toBe(false);
    expect(isPluginRestartRequired()).toBe(true);
    expect(setTimeout).not.toHaveBeenCalledWith(expect.any(Function), 1000);
    expect(fixture.restartSpy).not.toHaveBeenCalled();
  });

  it('frees the storage names the plugin claimed', async () => {
    const plugin = writeDeletablePlugin(true);
    claimStorageNames(compilePluginStorage('delete-me', { tables: {}, migrations: [] }, { reservedTables: new Set() }));
    expect(() => assertNamespaceUnclaimed('Delete.Me', 'delete_me')).toThrow(/plugin "delete-me"/);

    await uninstaller().deletePlugin(plugin.id);

    expect(() => assertNamespaceUnclaimed('Delete.Me', 'delete_me')).not.toThrow();
  });
});
