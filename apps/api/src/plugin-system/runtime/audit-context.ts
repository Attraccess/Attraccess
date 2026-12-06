import type { PluginAuditContext, PluginAuditHostProvider, PluginAuditQuery } from '@attraccess/plugins-backend-sdk';

/** A plugin's audit read as the host receives it: scoped to the plugin's id and the ids it had before. */
export type PluginHostAuditQuery = PluginAuditQuery & {
  pluginId: string;
  /** Older ids of the plugin (see runtime/plugin-identity); its entries recorded under them are its own too. */
  legacyPluginIds?: readonly string[];
};

/**
 * Missing foundation or storage failure is explicit; never log the event/error as a fallback. Reads also cover the
 * entries recorded under the plugin's `legacyIds` (ids it had before its id followed its name); they are worked out
 * on the first read.
 */
export function createPluginAuditContext(
  pluginId: string,
  resolve: () => PluginAuditHostProvider,
  legacyIds: () => readonly string[] = () => [],
): PluginAuditContext {
  return {
    async record(event) {
      try {
        return await resolve().record({ ...event, pluginId });
      } catch {
        return { status: 'unavailable' };
      }
    },
    async query(query) {
      try {
        const host = resolve();
        if (!host.query) return { status: 'unavailable' };
        // The host scopes the read to this plugin; whatever the plugin passes, the pluginId is the caller's.
        const scoped: PluginHostAuditQuery = { ...query, pluginId, legacyPluginIds: legacyIds() };
        return await host.query(scoped);
      } catch {
        return { status: 'unavailable' };
      }
    },
  };
}
