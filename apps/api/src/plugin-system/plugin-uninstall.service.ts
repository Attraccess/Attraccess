import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';

import { ModuleRef } from '@nestjs/core';

import { existsSync } from 'fs';

import { rm } from 'fs/promises';

import { join } from 'path';

import { PluginBleService } from './ble/plugin-ble.service';

import { readInstalledNpmPlugins } from './npm/package-models';
import { PluginService } from './plugin.service';
import { pluginIdOf } from './runtime/plugin-identity';
import { markPluginRestartRequired } from './runtime/restart-required';
import { markPluginRemoved, markPluginUninstalled } from './runtime/removed-plugins';

import { ResourceHealthService } from '../resources/health/resource-health.service';

import { clearAllPluginResourceHealth, retirePluginResourceHealth } from './runtime/plugin-resource-health';

import { retirePluginScada } from '../scada/plugin-data/plugin-scada-context';
import { SCADA_PLUGIN_DATA_STORE, type ScadaPluginDataStore } from '../scada/plugin-data/scada-plugin-data-store.port';

import { releaseStorageNames } from './plugin-storage/storage-registry';

/**
 * Removes the files of a plugin installed from a ZIP or the plugins folder and clears its quarantine, and stops what
 * the removed code still runs (for npm-installed plugins too). Its data is kept: deleting it is a separate step
 * (PluginDataService) that treats every install type the same.
 */
@Injectable()
export class PluginUninstallService {
  private static readonly logger = new Logger('PluginService');

  constructor(
    private readonly ble: PluginBleService,
    @Optional() private readonly moduleRef?: ModuleRef,
  ) {}

  /**
   * Removes the health entries (and SCADA data) of an uninstalled plugin, so no door stays blocked by a plugin that is gone (disabling
   * keeps them, an admin can clear those by hand). Used for uploaded and npm-installed plugins alike. A failure is
   * logged, never blocking.
   */
  async clearHealthEntries(pluginName: string): Promise<void> {
    // Its runtime runs until the restart: a report after the clear must not leave an entry behind.
    retirePluginResourceHealth(pluginName);
    try {
      const health = this.moduleRef?.get(ResourceHealthService, { strict: false });
      if (health) await clearAllPluginResourceHealth(pluginName, health);
    } catch (error) {
      PluginUninstallService.logger.error(`Failed to clear the health entries of plugin ${pluginName}`, error as Error);
    }
    await this.clearScadaData(pluginName);
  }

  /** The plugin's metrics leave the SCADA feed with it. */
  private async clearScadaData(pluginName: string): Promise<void> {
    retirePluginScada(pluginName);
    try {
      await this.moduleRef
        ?.get<ScadaPluginDataStore>(SCADA_PLUGIN_DATA_STORE, { strict: false })
        .deleteAllOfPlugin(pluginName);
    } catch (error) {
      PluginUninstallService.logger.error(`Failed to clear the SCADA data of plugin ${pluginName}`, error as Error);
    }
  }

  /**
   * The removed plugin's code runs until the restart: refuse its reader and BLE calls, and end the BLE sessions and
   * watches it already holds (its endpoints stay unless its data is deleted). A failure is logged.
   */
  async stopRemovedPlugin(pluginId: string): Promise<void> {
    markPluginRemoved(pluginId);
    try {
      await this.ble.closePluginSessions(pluginId, 'shutdown');
    } catch (error) {
      PluginUninstallService.logger.error(`Failed to close the BLE sessions of plugin ${pluginId}`, error as Error);
    }
  }

  async deletePlugin(pluginId: string) {
    // Refused plugins (SDK 1.x, unsupported engine) are listed too, so an admin can remove them.
    const plugin = PluginService.getManifestById(pluginId);

    if (!plugin) {
      PluginUninstallService.logger.error(`Plugin with id ${pluginId} not found`);
      throw new NotFoundException('Plugin not found');
    }

    const pluginFolder = join(PluginService.PLUGIN_PATH, plugin.pluginDirectory);

    // if folder does not exist, throw error
    if (!existsSync(pluginFolder)) {
      PluginUninstallService.logger.error(`Plugin folder ${pluginFolder} of plugin ${plugin.name} not found`);
      throw new NotFoundException('Plugin not found');
    }

    // Its code runs until the restart: refuse its reader and BLE calls and end its BLE sessions. Its data (tables,
    // readers, BLE endpoints) stays, as for an npm removal; the administrator's choice to delete it is carried out
    // afterwards from the host's data record (PluginDataService), without the bundle.
    await this.stopRemovedPlugin(plugin.id);

    // Another folder can hold the plugin of this name: what is kept by name is that plugin's then.
    const nameId = typeof plugin.name === 'string' ? pluginIdOf(plugin.name) : plugin.id;
    const ownsName =
      plugin.id === nameId ||
      (!PluginService.getManifestById(nameId) &&
        // Installed since the start: discovery finds it only after the restart.
        !readInstalledNpmPlugins().some(
          (installed) => installed.name === plugin.name && installed.installPath !== plugin.pluginDirectory,
        ));
    if (ownsName) await this.clearHealthEntries(plugin.name);

    // delete folder. The plugin's RBAC permission rows stay: deleting them would cascade to every role and
    // API-token grant. The next boot marks them unavailable, and a reinstall brings them back with their grants.
    await rm(pluginFolder, { recursive: true });
    // Its table and index names are free again: a reinstall before the restart must not meet its old claim.
    if (ownsName) releaseStorageNames(plugin.name);
    try {
      PluginService.clearPluginQuarantine(plugin.pluginDirectory);
    } catch (error) {
      PluginUninstallService.logger.error(
        `Failed to clear quarantine for deleted plugin ${plugin.name}`,
        error as Error,
      );
    }

    // Its files are gone; the code that runs from memory stops at the next restart.
    markPluginRestartRequired();
    // An install earlier in this process is undone: the plugin's data is a removed plugin's again.
    if (ownsName && typeof plugin.name === 'string') markPluginUninstalled(plugin.name);
  }
}
