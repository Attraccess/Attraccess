import { PluginPermission } from '@attraccess/plugins-backend-sdk';

/** The names of the plugins that run on this instance and may publish. Only their metrics are part of the feed. */
export interface ScadaActivePlugins {
  names(): Set<string>;
}

export const SCADA_ACTIVE_PLUGINS = Symbol.for('attraccess.scada.active-plugins');

/**
 * Of the loaded plugins, those whose values the feed may carry. One that lost the permission (an update, or a
 * downgrade) can no longer change or remove what it stored, so its values would stay in the feed unchanged for good.
 */
export function publishingPluginNames(
  loaded: ReadonlyArray<{ name: string; permissions?: readonly string[] }>,
  blocked: ReadonlySet<string>,
): Set<string> {
  return new Set(
    loaded
      .filter((plugin) => !blocked.has(plugin.name))
      .filter((plugin) => plugin.permissions?.includes(PluginPermission.PUBLISH_SCADA_DATA))
      .map((plugin) => plugin.name),
  );
}
