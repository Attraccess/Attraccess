import type { PluginAuditContext, PluginAuditHostProvider } from '@attraccess/plugins-backend-sdk';

/** Missing foundation or storage failure is explicit; never log the event/error as a fallback. */
export function createPluginAuditContext(pluginId: string, resolve: () => PluginAuditHostProvider): PluginAuditContext {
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
        return await host.query({ ...query, pluginId });
      } catch {
        return { status: 'unavailable' };
      }
    },
  };
}
