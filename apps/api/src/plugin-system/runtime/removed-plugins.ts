/**
 * Plugins an administrator removed while their code still runs from memory until the restart. Their reader and BLE
 * calls are refused, so a removed plugin cannot recreate the readers and endpoints its removal deleted, or keep driving
 * hardware. Held per process: the restart no longer loads them.
 */
const removedPluginIds = new Set<string>();

/**
 * Plugin names whose files an administrator installed in this process (upload, npm or marketplace install), by any
 * method. Their data belongs to an installed plugin again, although discovery only finds them after the restart and
 * the code of an earlier removal stays refused until then.
 */
const installedPluginNames = new Set<string>();

export function markPluginRemoved(pluginId: string): void {
  removedPluginIds.add(pluginId);
}

export function isPluginRemoved(pluginId: string): boolean {
  return removedPluginIds.has(pluginId);
}

/** The plugin's files were installed in this process: its data is an installed plugin's again. */
export function markPluginInstalled(pluginName: string): void {
  installedPluginNames.add(pluginName);
}

/** The plugin's files were removed in this process (after an install in it): its data is a removed plugin's again. */
export function markPluginUninstalled(pluginName: string): void {
  installedPluginNames.delete(pluginName);
}

/** The plugin names installed in this process, which discovery finds only after the restart. */
export function pluginsInstalledInThisProcess(): ReadonlySet<string> {
  return installedPluginNames;
}

/** Called when the plugin system is (re)configured, as at process start. */
export function clearRemovedPlugins(): void {
  removedPluginIds.clear();
  installedPluginNames.clear();
}

/** The message a removed plugin's refused host call carries. */
export const REMOVED_PLUGIN_MESSAGE = 'The plugin was removed; this call is refused until Attraccess restarts';
